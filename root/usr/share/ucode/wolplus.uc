'use strict';

import { open, popen, stat, mkdir, lsdir, unlink, chmod } from 'fs';
import { cursor } from 'uci';

export const ETHERWAKE_BIN = '/usr/bin/etherwake';
export const OPENSSL_BIN = '/usr/bin/openssl';
const PING_BIN = stat('/bin/ping') ? '/bin/ping' : 'ping';
const IP_BIN = stat('/sbin/ip') ? '/sbin/ip' : (stat('/usr/sbin/ip') ? '/usr/sbin/ip' : 'ip');
const ARPING_BIN = stat('/usr/sbin/arping') ? '/usr/sbin/arping' : null;
export const CONFIG_FILE = '/etc/config/wolplus';
export const RUN_DIR = '/tmp/wolplus_run';
export const SESSIONS_DIR = '/tmp/wolplus_run/sessions';
export const RATELIMIT_DIR = '/tmp/wolplus_run/ratelimit';

const CRYPT_ALPHABET = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const HASH_RE = /^\$6\$([./0-9A-Za-z]{8,16})\$([./0-9A-Za-z]{86})$/;
const MAC_RE = /^([0-9A-Fa-f]{1,2}:){5}[0-9A-Fa-f]{1,2}$/;
const IFACE_RE = /^[A-Za-z0-9_.:@-]{1,32}$/;
const SECTION_RE = /^[A-Za-z0-9_]{1,64}$/;
export const MODE_0700 = 448;
export const MODE_0600 = 384;

export function shellquote(s) {
	return "'" + replace('' + s, "'", "'\\''") + "'";
}

export function ensure_dir(path, mode) {
	let st = stat(path);
	if (!st) {
		mkdir(path, mode);
	}
	chmod(path, mode);
}

export function ensure_run_dirs() {
	ensure_dir(RUN_DIR, MODE_0700);
	ensure_dir(SESSIONS_DIR, MODE_0700);
	ensure_dir(RATELIMIT_DIR, MODE_0700);
}

export function random_bytes(len) {
	let fd = open('/dev/urandom', 'r');
	if (!fd)
		return null;

	let buf = fd.read(len);
	fd.close();

	if (!buf || length(buf) < len)
		return null;

	return buf;
}

export function random_hex(num_bytes) {
	let buf = random_bytes(num_bytes);
	if (!buf)
		return null;
	return lc(hexenc(buf));
}

export function random_salt(len) {
	let n = len || 16;
	let buf = random_bytes(n);
	if (!buf)
		return null;

	let out = '';
	for (let i = 0; i < n; i++) {
		let idx = ord(buf, i) & 63;
		out += substr(CRYPT_ALPHABET, idx, 1);
	}
	return out;
}

export function constant_time_equal(a, b) {
	if (type(a) != 'string' || type(b) != 'string')
		return false;

	let la = length(a);
	let lb = length(b);
	let max_len = la > lb ? la : lb;
	let diff = la ^ lb;

	for (let i = 0; i < max_len; i++) {
		let ca = i < la ? ord(a, i) : 0;
		let cb = i < lb ? ord(b, i) : 0;
		diff |= (ca ^ cb);
	}

	return diff == 0;
}

export function validate_password_input(password) {
	if (type(password) != 'string')
		return 'invalid_password_type';
	let len = length(password);
	if (len < 6)
		return 'password_too_short';
	if (len > 128)
		return 'password_too_long';
	if (index(password, '\n') >= 0 || index(password, '\r') >= 0 || index(password, '\x00') >= 0)
		return 'password_invalid_chars';
	return null;
}

export function is_valid_hash(h) {
	return type(h) == 'string' && match(h, HASH_RE) != null;
}

export function hash_password(password, salt) {
	if (type(password) != 'string' || length(password) < 1 || length(password) > 128)
		return null;
	if (index(password, '\n') >= 0 || index(password, '\r') >= 0 || index(password, '\x00') >= 0)
		return null;

	let use_salt = salt || random_salt(16);
	if (!use_salt || !match(use_salt, /^[./0-9A-Za-z]{8,16}$/))
		return null;

	ensure_run_dirs();

	let rnd = random_hex(16);
	if (!rnd)
		return null;

	let tmp_path = RUN_DIR + '/pw_' + rnd;
	let f = open(tmp_path, 'w');
	if (!f)
		return null;

	chmod(tmp_path, MODE_0600);
	f.write(password + '\n');
	f.close();

	let out = '';
	let cmd = OPENSSL_BIN + ' passwd -6 -salt ' + shellquote(use_salt) +
		' -stdin < ' + shellquote(tmp_path) + ' 2>/dev/null';
	let fd = popen(cmd, 'r');
	if (fd) {
		out = trim(fd.read('all') || '');
		fd.close();
	}

	unlink(tmp_path);

	if (!is_valid_hash(out))
		return null;

	return out;
}

export function verify_password(password, stored_hash) {
	if (type(password) != 'string' || !is_valid_hash(stored_hash))
		return false;

	let m = match(stored_hash, HASH_RE);
	if (!m)
		return false;

	let computed = hash_password(password, m[1]);
	if (!computed)
		return false;

	return constant_time_equal(computed, stored_hash);
}

export function clear_all_sessions() {
	let entries = lsdir(SESSIONS_DIR);
	if (!entries)
		return;
	for (let name in entries) {
		if (name != '.' && name != '..')
			unlink(SESSIONS_DIR + '/' + name);
	}
}

export function validate_section(section) {
	return type(section) == 'string' && match(section, SECTION_RE) != null;
}

export function validate_mac(mac) {
	return type(mac) == 'string' && match(mac, MAC_RE) != null;
}

export function validate_iface(iface) {
	return type(iface) == 'string' && match(iface, IFACE_RE) != null;
}

export function validate_ipv4(ip) {
	if (type(ip) != 'string')
		return false;
	let m = match(ip, /^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$/);
	if (!m)
		return false;
	for (let i = 1; i <= 4; i++) {
		let n = +m[i];
		if (n < 0 || n > 255)
			return false;
	}
	if (ip == '0.0.0.0' || ip == '255.255.255.255')
		return false;
	return true;
}

export function normalize_mac(mac) {
	if (!validate_mac(mac))
		return null;
	let parts = split(lc(mac), ':');
	if (length(parts) != 6)
		return null;
	let out = '';
	for (let i = 0; i < 6; i++) {
		let p = parts[i];
		if (length(p) == 1)
			p = '0' + p;
		out += (i > 0 ? ':' : '') + p;
	}
	return out;
}

export function list_clients(ctx) {
	let c = ctx || cursor();
	let list = [];

	c.foreach('wolplus', 'macclient', function(s) {
		if (!s || !s['.name'] || !validate_section(s['.name']))
			return;
		if (!validate_mac(s.macaddr || ''))
			return;
		push(list, {
			id: s['.name'],
			name: s.name || s.macaddr,
			macaddr: s.macaddr,
			maceth: s.maceth || ''
		});
	});

	return list;
}

export function awake_section(section) {
	if (!validate_section(section))
		return { ok: false, data: 'invalid section' };

	let ctx = cursor();
	let stype = ctx.get('wolplus', section);
	if (stype != 'macclient')
		return { ok: false, data: 'section not found' };

	let lan = ctx.get('wolplus', section, 'maceth') || '';
	let mac = ctx.get('wolplus', section, 'macaddr') || '';

	if (!validate_mac(mac))
		return { ok: false, data: 'missing or invalid MAC address' };

	if (lan != '' && !validate_iface(lan))
		return { ok: false, data: 'invalid network interface' };

	let cmd = ETHERWAKE_BIN + ' -D' +
		(lan ? ' -i ' + shellquote(lan) : '') +
		' -b ' + shellquote(mac) + ' 2>&1';

	let fd = popen(cmd, 'r');
	if (!fd)
		return { ok: false, data: 'failed to execute etherwake' };

	let out = fd.read('all') || '';
	let rc = fd.close();

	if (length(out) > 500)
		out = substr(out, 0, 500) + '...';

	let ok = (rc == 0) && !match(out, /error|fail|not found|missing/i);
	return { ok: ok, data: out };
}

function read_arp_table() {
	let f = open('/proc/net/arp', 'r');
	if (!f)
		return [];
	let raw = f.read('all') || '';
	f.close();

	let rows = [];
	let lines = split(raw, '\n');
	for (let i = 1; i < length(lines); i++) {
		let line = trim(lines[i]);
		if (line == '')
			continue;
		let cols = split(line, /\s+/);
		if (length(cols) < 6)
			continue;
		let ip = cols[0];
		let flags = lc(cols[2]);
		let mac = normalize_mac(cols[3]);
		let dev = cols[5];
		if (!validate_ipv4(ip))
			continue;
		push(rows, {
			ip: ip,
			flags: flags,
			complete: (flags != '0x0' && mac != null && mac != '00:00:00:00:00:00'),
			mac: mac || '',
			dev: validate_iface(dev) ? dev : ''
		});
	}
	return rows;
}

function find_arp_by_ip(ip) {
	let rows = read_arp_table();
	for (let i = 0; i < length(rows); i++) {
		if (rows[i].ip == ip)
			return rows[i];
	}
	return null;
}

function add_candidate_ip(list, seen, ip, from_config) {
	if (!validate_ipv4(ip) || seen[ip])
		return;
	seen[ip] = true;
	push(list, { ip: ip, from_config: !!from_config });
}

function collect_candidate_ips(ctx, norm_mac, cfg_ip) {
	let candidates = [];
	let seen = {};

	if (cfg_ip != '' && validate_ipv4(cfg_ip))
		add_candidate_ip(candidates, seen, cfg_ip, true);

	let arp_rows = read_arp_table();
	for (let i = 0; i < length(arp_rows); i++) {
		if (arp_rows[i].complete && arp_rows[i].mac == norm_mac)
			add_candidate_ip(candidates, seen, arp_rows[i].ip, false);
	}

	let lease_files = {};
	let has_lease_cfg = false;
	try {
		ctx.foreach('dhcp', 'dnsmasq', function(s) {
			if (s && type(s.leasefile) == 'string' && s.leasefile != '') {
				lease_files[s.leasefile] = true;
				has_lease_cfg = true;
			}
		});
	} catch (e) {}
	if (!has_lease_cfg)
		lease_files['/tmp/dhcp.leases'] = true;

	for (let lf in lease_files) {
		let f = open(lf, 'r');
		if (!f)
			continue;
		let raw = f.read('all') || '';
		f.close();
		let lines = split(raw, '\n');
		for (let i = 0; i < length(lines); i++) {
			let line = trim(lines[i]);
			if (line == '')
				continue;
			let cols = split(line, /\s+/);
			if (length(cols) >= 3 && normalize_mac(cols[1]) == norm_mac)
				add_candidate_ip(candidates, seen, cols[2], false);
		}
	}

	try {
		ctx.foreach('dhcp', 'host', function(s) {
			if (!s || !s.mac || !s.ip)
				return;
			let macs = (type(s.mac) == 'array') ? s.mac : [ s.mac ];
			for (let i = 0; i < length(macs); i++) {
				let tokens = split('' + macs[i], /[\s,]+/);
				for (let j = 0; j < length(tokens); j++) {
					if (normalize_mac(tokens[j]) == norm_mac) {
						add_candidate_ip(candidates, seen, '' + s.ip, false);
						return;
					}
				}
			}
		});
	} catch (e) {}

	let ef = open('/etc/ethers', 'r');
	if (ef) {
		let raw = ef.read('all') || '';
		ef.close();
		let lines = split(raw, '\n');
		for (let i = 0; i < length(lines); i++) {
			let line = trim(lines[i]);
			if (line == '' || substr(line, 0, 1) == '#')
				continue;
			let cols = split(line, /\s+/);
			if (length(cols) >= 2 && normalize_mac(cols[0]) == norm_mac)
				add_candidate_ip(candidates, seen, cols[1], false);
		}
	}

	for (let i = 0; i < length(arp_rows); i++) {
		if (!arp_rows[i].complete && arp_rows[i].mac == norm_mac)
			add_candidate_ip(candidates, seen, arp_rows[i].ip, false);
	}

	return candidates;
}

function run_quiet(cmd) {
	let fd = popen(cmd, 'r');
	if (!fd)
		return -1;
	fd.read('all');
	return fd.close();
}

function arp_matches_target(arp_row, norm_mac, from_config) {
	if (!arp_row || !arp_row.complete)
		return false;
	if (arp_row.mac == norm_mac)
		return true;
	return !!from_config;
}

function probe_ipv4(ip, norm_mac, from_config) {
	let pre_arp = find_arp_by_ip(ip);
	let ping_cmd = PING_BIN + ' -c 1 -W 1 -w 1 ' + shellquote(ip) + ' >/dev/null 2>&1';

	if (run_quiet(ping_cmd) == 0) {
		let post_arp = find_arp_by_ip(ip);
		if (!post_arp)
			return true;
		return arp_matches_target(post_arp, norm_mac, from_config);
	}

	let post_arp = find_arp_by_ip(ip);
	if (!pre_arp || !pre_arp.complete)
		return arp_matches_target(post_arp, norm_mac, from_config);

	if (pre_arp.dev != '') {
		let flush_cmd = IP_BIN + ' neigh del ' + shellquote(ip) + ' dev ' + shellquote(pre_arp.dev) + ' >/dev/null 2>&1; ' +
			IP_BIN + ' neigh flush to ' + shellquote(ip) + ' dev ' + shellquote(pre_arp.dev) + ' >/dev/null 2>&1';
		run_quiet(flush_cmd);

		let mid_arp = find_arp_by_ip(ip);
		if (!mid_arp || !mid_arp.complete) {
			if (run_quiet(ping_cmd) == 0) {
				let arp2 = find_arp_by_ip(ip);
				if (!arp2)
					return true;
				return arp_matches_target(arp2, norm_mac, from_config);
			}
			let arp2 = find_arp_by_ip(ip);
			return arp_matches_target(arp2, norm_mac, from_config);
		}

		if (ARPING_BIN) {
			let arping_cmd = ARPING_BIN + ' -f -c 1 -w 1 -I ' + shellquote(pre_arp.dev) + ' ' + shellquote(ip) + ' >/dev/null 2>&1';
			if (run_quiet(arping_cmd) == 0)
				return true;
		}
	}

	return false;
}

function probe_ipv6_neighbor(norm_mac) {
	let fd = popen(IP_BIN + ' -6 neigh show 2>/dev/null', 'r');
	if (!fd)
		return null;
	let raw = fd.read('all') || '';
	fd.close();
	if (raw == '')
		return null;

	let lines = split(raw, '\n');
	for (let i = 0; i < length(lines); i++) {
		let line = trim(lines[i]);
		if (line == '')
			continue;
		let cols = split(line, /\s+/);
		if (length(cols) < 5)
			continue;
		let ip6 = cols[0];
		if (!match(ip6, /^[0-9A-Fa-f:]+$/))
			continue;

		let dev = '';
		let lladdr = '';
		for (let j = 1; j < length(cols) - 1; j++) {
			if (cols[j] == 'dev')
				dev = cols[j + 1];
			else if (cols[j] == 'lladdr')
				lladdr = cols[j + 1];
		}

		if (normalize_mac(lladdr) != norm_mac)
			continue;

		let target = ip6;
		if (match(lc(ip6), /^fe80:/)) {
			if (!validate_iface(dev))
				continue;
			target = ip6 + '%' + dev;
		}

		let cmd = PING_BIN + ' -6 -c 1 -W 1 -w 1 ' + shellquote(target) + ' >/dev/null 2>&1';
		if (run_quiet(cmd) == 0)
			return ip6;
		break;
	}
	return null;
}

export function check_section_status(section) {
	if (!validate_section(section))
		return { ok: false, error: 'invalid_section', data: 'invalid section' };

	let ctx = cursor();
	let stype = ctx.get('wolplus', section);
	if (stype != 'macclient')
		return { ok: false, error: 'section_not_found', data: 'section not found' };

	let mac = ctx.get('wolplus', section, 'macaddr') || '';
	let norm_mac = normalize_mac(mac);
	if (!norm_mac)
		return { ok: false, error: 'invalid_mac', data: 'missing or invalid MAC address' };

	let cfg_ip = trim(ctx.get('wolplus', section, 'ipaddr') || '');
	let candidates = collect_candidate_ips(ctx, norm_mac, cfg_ip);
	let max_probes = length(candidates) > 2 ? 2 : length(candidates);
	let last_ip = '';

	for (let i = 0; i < max_probes; i++) {
		let cand = candidates[i];
		last_ip = cand.ip;
		if (probe_ipv4(cand.ip, norm_mac, cand.from_config)) {
			return {
				ok: true,
				online: true,
				ip: cand.ip
			};
		}
	}

	let ip6 = probe_ipv6_neighbor(norm_mac);
	if (ip6) {
		return {
			ok: true,
			online: true,
			ip: ip6
		};
	}

	return {
		ok: true,
		online: false,
		ip: last_ip,
		reason: last_ip == '' ? 'no_ip' : 'unreachable'
	};
}

export function get_standalone_config(ctx) {
	let c = ctx || cursor();
	let enabled = c.get('wolplus', 'standalone', 'enabled') == '1';
	let port = +(c.get('wolplus', 'standalone', 'port') || 8099);
	if (port < 1024 || port > 65535)
		port = 8099;

	let listen_scope = c.get('wolplus', 'standalone', 'listen_scope') || 'lan';
	if (listen_scope != 'lan' && listen_scope != 'all')
		listen_scope = 'lan';

	let session_ttl = +(c.get('wolplus', 'standalone', 'session_ttl') || 300);
	if (session_ttl != 60 && session_ttl != 300 && session_ttl != 900 &&
		session_ttl != 1800 && session_ttl != 3600 && session_ttl != 21600)
		session_ttl = 300;

	let password_hash = c.get('wolplus', 'standalone', 'password_hash') || '';

	return {
		enabled: enabled,
		port: port,
		listen_scope: listen_scope,
		session_ttl: session_ttl,
		password_hash: password_hash,
		password_set: is_valid_hash(password_hash)
	};
}

export function get_lan_ip() {
	let fd = popen('ubus call network.interface.lan status 2>/dev/null', 'r');
	if (fd) {
		let raw = fd.read('all') || '';
		fd.close();
		if (raw != '') {
			try {
				let data = json(raw);
				if (data && data['ipv4-address'] && length(data['ipv4-address']) > 0 && data['ipv4-address'][0].address)
					return data['ipv4-address'][0].address;
			} catch (e) {}
		}
	}

	let c = cursor();
	let ip = c.get('network', 'lan', 'ipaddr') || '';
	if (type(ip) == 'array' && length(ip) > 0)
		ip = ip[0];
	if (type(ip) == 'string' && ip != '')
		return split(ip, '/')[0];

	return '';
}

export function is_service_running() {
	let fd = popen('ubus call service list \'{"name":"wolplus"}\' 2>/dev/null', 'r');
	if (!fd)
		return false;

	let raw = fd.read('all') || '';
	fd.close();
	if (raw == '')
		return false;

	try {
		let data = json(raw);
		return !!(data && data.wolplus && data.wolplus.instances &&
			data.wolplus.instances.standalone && data.wolplus.instances.standalone.running);
	} catch (e) {
		return false;
	}
}
