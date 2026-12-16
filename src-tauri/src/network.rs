//! Local network scan for SSH hosts (TCP/22) with MAC resolution (ARP) so the
//! UI can filter board candidates by the manufacturer's MAC prefix.

use std::collections::BTreeSet;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;

const SSH_PORT: u16 = 22;
const CONNECT_TIMEOUT_MS: u64 = 450;
const MAX_HOSTS: usize = 1024;
const WORKER_THREADS: usize = 64;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SshScanDevice {
    pub ip: String,
    pub mac: Option<String>,
    pub mac_prefix: Option<String>,
    pub ssh_banner: Option<String>,
    pub response_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkScanResult {
    pub subnets: Vec<String>,
    pub scanned_hosts: u32,
    pub ssh_hosts_count: u32,
    pub devices: Vec<SshScanDevice>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct LocalNet {
    ip: Ipv4Addr,
    prefix: u8,
    alias: String,
}

fn is_virtual_alias(alias: &str) -> bool {
    let a = alias.to_lowercase();
    [
        "vethernet",
        "loopback",
        "wsl",
        "hyper-v",
        "docker",
        "tailscale",
        "zerotier",
        "vmware",
        "virtualbox",
        "bluetooth",
        "npcap",
        "tap-",
    ]
    .iter()
    .any(|needle| a.contains(needle))
}

fn parse_networks_output(stdout: &str) -> Vec<LocalNet> {
    let mut nets = Vec::new();
    for line in stdout.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let (addr_part, alias) = match line.split_once('|') {
            Some((l, r)) => (l.trim(), r.trim()),
            None => (line, ""),
        };
        let Some((ip_part, prefix_part)) = addr_part.split_once('/') else {
            continue;
        };
        let Ok(ip) = ip_part.trim().parse::<Ipv4Addr>() else {
            continue;
        };
        let Ok(prefix) = prefix_part.trim().parse::<u8>() else {
            continue;
        };
        if prefix == 0 || prefix > 32 || ip.is_loopback() || ip.is_link_local() {
            continue;
        }
        if is_virtual_alias(alias) {
            continue;
        }
        nets.push(LocalNet {
            ip,
            prefix,
            alias: alias.to_string(),
        });
    }
    nets
}

fn fallback_local_network() -> Option<LocalNet> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    // UDP connect does not send any packets; it only resolves the local route.
    socket.connect("8.8.8.8:80").ok()?;
    let ip = match socket.local_addr().ok()?.ip() {
        IpAddr::V4(v4) => v4,
        IpAddr::V6(_) => return None,
    };
    if ip.is_loopback() || ip.is_unspecified() {
        return None;
    }
    Some(LocalNet {
        ip,
        prefix: 24,
        alias: "default".into(),
    })
}

fn detect_local_networks() -> (Vec<LocalNet>, Vec<String>) {
    let mut warnings = Vec::new();
    let powershell = std::env::var("SystemRoot")
        .map(|r| {
            std::path::PathBuf::from(r)
                .join("System32")
                .join("WindowsPowerShell")
                .join("v1.0")
                .join("powershell.exe")
        })
        .unwrap_or_else(|_| std::path::PathBuf::from("powershell.exe"));
    let script = "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.AddressState -eq 'Preferred' -and $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { \"$($_.IPAddress)/$($_.PrefixLength)|$($_.InterfaceAlias)\" }";
    let mut cmd = Command::new(&powershell);
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        script,
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut nets = Vec::new();
    match cmd.output() {
        Ok(out) if out.status.success() => {
            let text = String::from_utf8_lossy(&out.stdout);
            nets = parse_networks_output(&text);
        }
        Ok(out) => {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            if !err.is_empty() {
                warnings.push(format!(
                    "Could not enumerate network interfaces with PowerShell: {err}"
                ));
            }
        }
        Err(e) => {
            warnings.push(format!(
                "Could not run PowerShell to enumerate network interfaces: {e}"
            ));
        }
    }

    if nets.is_empty() {
        if let Some(net) = fallback_local_network() {
            warnings.push(format!(
                "Network interfaces could not be listed; scanning the default /24 around {}",
                net.ip
            ));
            nets.push(net);
        }
    }
    (nets, warnings)
}

fn build_scan_plan(nets: &[LocalNet], own_ips: &[Ipv4Addr]) -> (Vec<String>, Vec<Ipv4Addr>, Vec<String>) {
    let mut subnets: Vec<String> = Vec::new();
    let mut hosts: BTreeSet<Ipv4Addr> = BTreeSet::new();
    let mut warnings: Vec<String> = Vec::new();
    let own: BTreeSet<Ipv4Addr> = own_ips.iter().copied().collect();

    for net in nets {
        let mut ip_num = u32::from(net.ip);
        let mut prefix = net.prefix;
        if prefix < 23 {
            // Avoid scanning huge corporate/VPN ranges: restrict to the local /24.
            let local24 = Ipv4Addr::from(ip_num & 0xFFFF_FF00);
            warnings.push(format!(
                "Interface {} ({}) has a large subnet (/{prefix}); scanning only {local24}/24",
                if net.alias.is_empty() { "unknown" } else { &net.alias },
                net.ip
            ));
            ip_num = u32::from(local24);
            prefix = 24;
        }
        let mask = if prefix == 0 {
            0
        } else {
            !0u32 << (32 - prefix as u32)
        };
        let network = ip_num & mask;
        let broadcast = network | !mask;
        let cidr = format!("{}/{}", Ipv4Addr::from(network), prefix);
        if !subnets.iter().any(|s| s == &cidr) {
            subnets.push(cidr);
        }
        let first = network.saturating_add(1);
        let last = broadcast.saturating_sub(1);
        let mut ip = first;
        loop {
            if ip > last {
                break;
            }
            let addr = Ipv4Addr::from(ip);
            if !own.contains(&addr) {
                if hosts.len() >= MAX_HOSTS {
                    warnings.push(format!(
                        "Host limit ({MAX_HOSTS}) reached; some addresses were not scanned"
                    ));
                    break;
                }
                hosts.insert(addr);
            }
            match ip.checked_add(1) {
                Some(next) => ip = next,
                None => break,
            }
        }
    }
    (subnets, hosts.into_iter().collect(), warnings)
}

fn probe_ssh(addr: SocketAddr, timeout: Duration) -> Option<(Option<String>, u64)> {
    let start = Instant::now();
    let mut stream = TcpStream::connect_timeout(&addr, timeout).ok()?;
    let rtt = start.elapsed().as_millis() as u64;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(400)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(400)));
    let mut banner: Option<String> = None;
    let mut buf = [0u8; 256];
    use std::io::Read;
    if let Ok(n) = stream.read(&mut buf) {
        if n > 0 {
            let text = String::from_utf8_lossy(&buf[..n]);
            if let Some(line) = text.lines().next() {
                let line = line.trim().trim_end_matches('\r');
                if !line.is_empty() {
                    banner = Some(line.chars().take(120).collect());
                }
            }
        }
    }
    Some((banner, rtt))
}

pub fn mac_prefix_of(mac: &str) -> Option<String> {
    let parts: Vec<&str> = mac.split(':').collect();
    if parts.len() >= 3 {
        Some(format!(
            "{}:{}:{}",
            parts[0].to_uppercase(),
            parts[1].to_uppercase(),
            parts[2].to_uppercase()
        ))
    } else {
        None
    }
}

#[cfg(windows)]
fn resolve_mac(ip: Ipv4Addr) -> Option<String> {
    use windows_sys::Win32::NetworkManagement::IpHelper::SendARP;
    let mut mac = [0u8; 8];
    let mut len: u32 = 6;
    let dest = u32::from_ne_bytes(ip.octets());
    let r = unsafe {
        SendARP(
            dest,
            0,
            mac.as_mut_ptr() as *mut core::ffi::c_void,
            &mut len,
        )
    };
    if r != 0 || len < 6 || mac[..6].iter().all(|&b| b == 0) {
        return None;
    }
    Some(format!(
        "{:02X}:{:02X}:{:02X}:{:02X}:{:02X}:{:02X}",
        mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]
    ))
}

#[cfg(not(windows))]
fn resolve_mac(_ip: Ipv4Addr) -> Option<String> {
    None
}

pub fn scan_ssh_hosts() -> Result<NetworkScanResult, String> {
    let (nets, mut warnings) = detect_local_networks();
    if nets.is_empty() {
        return Err(
            "Could not determine any local IPv4 network to scan. Check that the PC is connected to the board's network."
                .into(),
        );
    }
    let own_ips: Vec<Ipv4Addr> = nets.iter().map(|n| n.ip).collect();
    let (subnets, hosts, plan_warnings) = build_scan_plan(&nets, &own_ips);
    warnings.extend(plan_warnings);
    if hosts.is_empty() {
        return Err("The detected subnets contain no hosts to scan".into());
    }
    let scanned_hosts = hosts.len() as u32;

    let hosts = Arc::new(hosts);
    let next = Arc::new(AtomicUsize::new(0));
    let results: Arc<Mutex<Vec<(Ipv4Addr, Option<String>, u64)>>> = Arc::new(Mutex::new(Vec::new()));
    let workers = WORKER_THREADS.min(hosts.len());
    let timeout = Duration::from_millis(CONNECT_TIMEOUT_MS);

    let mut handles = Vec::new();
    for _ in 0..workers {
        let hosts = hosts.clone();
        let next = next.clone();
        let results = results.clone();
        handles.push(thread::spawn(move || loop {
            let idx = next.fetch_add(1, Ordering::SeqCst);
            if idx >= hosts.len() {
                break;
            }
            let ip = hosts[idx];
            if let Some((banner, rtt)) = probe_ssh(SocketAddr::new(IpAddr::V4(ip), SSH_PORT), timeout) {
                if let Ok(mut guard) = results.lock() {
                    guard.push((ip, banner, rtt));
                }
            }
        }));
    }
    for h in handles {
        let _ = h.join();
    }

    let mut found = results
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    found.sort_by_key(|(ip, _, _)| u32::from(*ip));

    let mut devices = Vec::new();
    for (ip, banner, rtt) in found {
        let mac = resolve_mac(ip);
        let mac_prefix = mac.as_deref().and_then(mac_prefix_of);
        devices.push(SshScanDevice {
            ip: ip.to_string(),
            mac,
            mac_prefix,
            ssh_banner: banner,
            response_ms: Some(rtt),
        });
    }
    let ssh_hosts_count = devices.len() as u32;

    Ok(NetworkScanResult {
        subnets,
        scanned_hosts,
        ssh_hosts_count,
        devices,
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_powershell_output_and_skips_virtual_adapters() {
        let out = "192.168.1.50/24|Ethernet\n\
                   10.0.0.5/8|vEthernet (WSL)\n\
                   172.20.4.1/16|Ethernet 2\n\
                   127.0.0.1/8|Loopback Pseudo-Interface 1\n\
                   169.254.3.4/16|Ethernet 3\n\
                   garbage line\n";
        let nets = parse_networks_output(out);
        assert_eq!(nets.len(), 2);
        assert_eq!(nets[0].ip, Ipv4Addr::new(192, 168, 1, 50));
        assert_eq!(nets[0].prefix, 24);
        assert_eq!(nets[1].ip, Ipv4Addr::new(172, 20, 4, 1));
        assert_eq!(nets[1].prefix, 16);
    }

    #[test]
    fn builds_hosts_for_slash_24_and_skips_own_ip() {
        let nets = vec![LocalNet {
            ip: Ipv4Addr::new(192, 168, 1, 50),
            prefix: 24,
            alias: "Ethernet".into(),
        }];
        let (subnets, hosts, warnings) = build_scan_plan(&nets, &[Ipv4Addr::new(192, 168, 1, 50)]);
        assert_eq!(subnets, vec!["192.168.1.0/24".to_string()]);
        assert_eq!(hosts.len(), 253);
        assert!(!hosts.contains(&Ipv4Addr::new(192, 168, 1, 50)));
        assert!(hosts.contains(&Ipv4Addr::new(192, 168, 1, 1)));
        assert!(hosts.contains(&Ipv4Addr::new(192, 168, 1, 254)));
        assert!(!hosts.contains(&Ipv4Addr::new(192, 168, 1, 0)));
        assert!(!hosts.contains(&Ipv4Addr::new(192, 168, 1, 255)));
        assert!(warnings.is_empty());
    }

    #[test]
    fn large_subnet_is_limited_to_local_slash_24() {
        let nets = vec![LocalNet {
            ip: Ipv4Addr::new(10, 12, 34, 56),
            prefix: 16,
            alias: "Corp".into(),
        }];
        let (subnets, hosts, warnings) = build_scan_plan(&nets, &[Ipv4Addr::new(10, 12, 34, 56)]);
        assert_eq!(subnets, vec!["10.12.34.0/24".to_string()]);
        assert_eq!(hosts.len(), 253);
        assert_eq!(warnings.len(), 1);
        assert!(warnings[0].contains("10.12.34.0/24"));
    }

    #[test]
    fn mac_prefix_extracts_first_three_octets() {
        assert_eq!(
            mac_prefix_of("70:f1:76:12:34:56").as_deref(),
            Some("70:F1:76")
        );
        assert_eq!(mac_prefix_of("70:F1"), None);
    }

    #[test]
    fn probes_ssh_endpoint_and_reads_banner() {
        use std::io::Write;
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let _ = stream.write_all(b"SSH-2.0-dropbear_2022.83\r\n");
                std::thread::sleep(Duration::from_millis(100));
            }
        });
        let (banner, rtt) = probe_ssh(addr, Duration::from_millis(500)).unwrap();
        handle.join().unwrap();
        assert_eq!(banner.as_deref(), Some("SSH-2.0-dropbear_2022.83"));
        assert!(rtt < 500);
    }

    /// Optional live scan check. Set YOCTO_TEST_NETWORK_SCAN=1.
    #[test]
    fn live_network_scan_returns_result() {
        if std::env::var("YOCTO_TEST_NETWORK_SCAN").is_err() {
            return;
        }
        let result = scan_ssh_hosts().expect("scan should not fail");
        assert!(!result.subnets.is_empty());
        assert!(result.scanned_hosts > 0);
        println!(
            "subnets={:?} scanned={} ssh_hosts={} devices={:?} warnings={:?}",
            result.subnets, result.scanned_hosts, result.ssh_hosts_count, result.devices, result.warnings
        );
    }
}
