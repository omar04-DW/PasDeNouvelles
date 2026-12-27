// Compares the skills named in an offer with those in the user's own profile.
// A fixed vocabulary keeps the result predictable and easy to explain.

import { fold } from "./text.js";

// Label, then extra spellings. The label itself is always searched.
const VOCABULARY = `
Active Directory|ad ds|azure ad|entra id
Ansible
Apache
API REST|rest api|restful
AWS|amazon web services
Azure
Bash|shell unix|scripting shell
Burp Suite|burpsuite
C++
C#
Cisco|ccna|ccnp
Cloud
CSS
Cybersécurité|cybersecurity|sécurité informatique|sécurité des systèmes d'information|ssi
DevOps
DevSecOps
DHCP
DNS
Docker|conteneurisation
EBIOS|ebios rm
EDR|xdr
Elasticsearch|elk|elastic stack
Exchange
Firewall|pare-feu|pare-feux|firewalls
Forensic|forensique|dfir
Fortinet|fortigate
Git|github|gitlab
GLPI
GPO|stratégies de groupe
Grafana
HTML
Hyper-V
IAM|gestion des identités
IDS/IPS|ids|ips|suricata|snort
ISO 27001|iso27001|iso 27005
ITIL
Java
JavaScript
Jenkins
Jira
Kali Linux|kali
Kubernetes|k8s
Linux|debian|ubuntu|red hat|rhel|centos
Metasploit
Microsoft 365|office 365|m365|o365
MITRE ATT&CK|mitre
MongoDB
MySQL|mariadb
Nagios|centreon|zabbix
Nessus|qualys|openvas
Nginx
NIS 2|nis2
Nmap
Node.js|nodejs
OWASP
Palo Alto
Pentest|test d'intrusion|tests d'intrusion|penetration testing
PHP
PostgreSQL
PowerShell
Prometheus
Python
React
Reverse engineering|rétro-ingénierie
RGPD|gdpr
Rust
Sentinel|microsoft sentinel
SIEM
SOC|security operations center
Splunk
SQL
Support utilisateur|helpdesk|support technique
Symfony
TCP/IP|tcp ip
Terraform
TypeScript
Veeam
VirtualBox
VLAN|vlans
VMware|vsphere|esxi
VPN|ipsec
Vue.js|vuejs
Wazuh
Wi-Fi|wifi
Windows Server
Wireshark
Anglais|english
`;

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SKILLS = VOCABULARY.trim().split("\n").map((line) => {
  const spellings = line.split("|").map((name) => escape(fold(name)));
  // \b fails after "c++" and "c#", so the edges are written out. A following
  // + or # is refused too, or "C" style names would match inside "C++".
  return { label: line.split("|")[0], pattern: new RegExp(`(?<![a-z0-9])(?:${spellings.join("|")})(?![a-z0-9+#])`) };
});

export function findSkills(text) {
  const folded = fold(text);
  return SKILLS.filter(({ pattern }) => pattern.test(folded)).map(({ label }) => label);
}

export function compareSkills(offerSkills, profileText) {
  const mine = new Set(findSkills(profileText));
  return {
    matched: offerSkills.filter((skill) => mine.has(skill)),
    missing: offerSkills.filter((skill) => !mine.has(skill)),
    profileEmpty: mine.size === 0,
  };
}
