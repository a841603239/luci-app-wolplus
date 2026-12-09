'use strict';

import { open, popen, stat, mkdir, lsdir, unlink, chmod } from 'fs';
import { cursor } from 'uci';

export const ETHERWAKE_BIN = '/usr/bin/etherwake';
export const OPENSSL_BIN = '/usr/bin/openssl';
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

export function get_standalone_config(ctx) {
	let c = ctx || cursor();
	let enabled = c.get('wolplus', 'standalone', 'enabled') == '1';
	let port = +(c.get('wolplus', 'standalone', 'port') || 8099);
	if (port < 1024 || port > 65535)
		port = 8099;

	let listen_scope = c.get('wolplus', 'standalone', 'listen_scope') || 'lan';
	if (listen_scope != 'lan' && listen_scope != 'all')
		listen_scope = 'lan';

	let https = c.get('wolplus', 'standalone', 'https') == '1';
	let cert = c.get('wolplus', 'standalone', 'cert') || '/etc/uhttpd.crt';
	let key = c.get('wolplus', 'standalone', 'key') || '/etc/uhttpd.key';
	let session_ttl = +(c.get('wolplus', 'standalone', 'session_ttl') || 3600);
	if (session_ttl < 300 || session_ttl > 604800)
		session_ttl = 3600;

	let password_hash = c.get('wolplus', 'standalone', 'password_hash') || '';

	return {
		enabled: enabled,
		port: port,
		listen_scope: listen_scope,
		https: https,
		cert: cert,
		key: key,
		session_ttl: session_ttl,
		password_hash: password_hash,
		password_set: is_valid_hash(password_hash)
	};
}

export function check_tls_lib() {
	return stat('/usr/lib/libustream-ssl.so') != null ||
		stat('/lib/libustream-ssl.so') != null;
}

export function check_cert_files(cert, key) {
	if (!cert || !key)
		return false;
	let sc = stat(cert);
	let sk = stat(key);
	return sc != null && sc.type == 'file' && sk != null && sk.type == 'file';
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
