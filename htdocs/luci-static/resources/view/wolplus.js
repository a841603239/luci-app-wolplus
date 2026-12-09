'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require ui';
'require tools.widgets as widgets';

return view.extend({
	callHostHints: rpc.declare({
		object: 'luci-rpc',
		method: 'getHostHints',
		expect: { '': {} }
	}),

	callAwake: rpc.declare({
		object: 'luci.wolplus',
		method: 'awake',
		params: ['section'],
		expect: {}
	}),

	callStatus: rpc.declare({
		object: 'luci.wolplus',
		method: 'status',
		expect: {}
	}),

	callSetPassword: rpc.declare({
		object: 'luci.wolplus',
		method: 'set_password',
		params: ['password'],
		expect: {}
	}),

	callClearSessions: rpc.declare({
		object: 'luci.wolplus',
		method: 'clear_sessions',
		expect: {}
	}),

	load() {
		return Promise.all([
			uci.load('wolplus'),
			L.resolveDefault(this.callHostHints(), {}),
			L.resolveDefault(this.callStatus(), {})
		]);
	},

	buildStatusElement(st) {
		const nodes = [];
		const running = !!st.running;
		const pwSet = !!st.password_set;

		const runBadge = E('span', {
			'style': 'display:inline-block;padding:2px 8px;border-radius:4px;font-weight:600;margin-right:8px;' +
				(running ? 'background:#dcfce7;color:#166534;' : 'background:#f1f5f9;color:#475569;')
		}, running ? _('Running') : _('Stopped'));

		const pwBadge = E('span', {
			'style': 'display:inline-block;padding:2px 8px;border-radius:4px;font-weight:600;margin-right:8px;' +
				(pwSet ? 'background:#dbeafe;color:#1e40af;' : 'background:#fef3c7;color:#92400e;')
		}, pwSet ? _('Password Set') : _('Password Not Set'));

		nodes.push(E('div', { 'style': 'margin-bottom:6px;' }, [ runBadge, pwBadge ]));

		if (running && st.port) {
			const proto = st.https ? 'https' : 'http';
			let host = (st.listen_scope === 'all')
				? (window.location.hostname || st.lan_ip)
				: (st.lan_ip || window.location.hostname);
			if (host && host.indexOf(':') >= 0 && host.charAt(0) !== '[')
				host = '[' + host + ']';
			const url = '%s://%s:%d'.format(proto, host, st.port);
			nodes.push(E('div', {}, [
				_('Access URL') + ': ',
				E('a', {
					'href': url,
					'target': '_blank',
					'rel': 'noopener noreferrer'
				}, url)
			]));
		} else if (st.enabled && !pwSet) {
			nodes.push(E('div', { 'style': 'color:#b45309;' },
				_('Standalone service is enabled, but will not start until an access password is set.')));
		} else if (st.enabled && st.https && (!st.tls_lib_available || !st.cert_exists)) {
			nodes.push(E('div', { 'style': 'color:#dc2626;' },
				!st.tls_lib_available
					? _('HTTPS is enabled, but no TLS library (libustream-*) is installed.')
					: _('HTTPS is enabled, but the certificate or private key file does not exist.')));
		}

		return E('div', { 'id': 'wolplus-standalone-status' }, nodes);
	},

	render(loadResults) {
		const hosts = loadResults[1] || {};
		const st = loadResults[2] || {};
		this.standaloneStatus = st;

		if (st.enabled && st.password_set && !st.running) {
			setTimeout(L.bind(function() {
				this.refreshStatusUI();
			}, this), 1500);
		}

		if (!uci.get('wolplus', 'standalone'))
			uci.add('wolplus', 'standalone', 'standalone');

		let m, s, o;

		m = new form.Map('wolplus', _('Wake on LAN +'),
			_('Wake on LAN is a mechanism to remotely boot computers in the local network.') +
			'<br/><br/><a href="https://github.com/sundaqiang/openwrt-packages" target="_blank">Powered by sundaqiang</a>');
		this.map = m;

		/* Section 1: Host Clients */
		s = m.section(form.GridSection, 'macclient', _('Host Clients'));
		s.anonymous = true;
		s.addremove = true;
		s.sortable = true;
		s.nodescriptions = true;

		o = s.option(form.Value, 'name', _('Name'));
		o.rmempty = false;
		o.datatype = 'string';

		o = s.option(form.Value, 'macaddr', _('MAC Address'));
		o.rmempty = false;
		o.datatype = 'macaddr';
		L.sortedKeys(hosts).forEach(function(mac) {
			const hint = hosts[mac].name ||
				L.toArray(hosts[mac].ipaddrs || hosts[mac].ipv4)[0] ||
				L.toArray(hosts[mac].ip6addrs || hosts[mac].ipv6)[0];
			o.value(mac, hint ? '%s (%s)'.format(mac, hint) : mac);
		});

		o = s.option(widgets.DeviceSelect, 'maceth', _('Network Interface'));
		o.rmempty = false;
		o.noaliases = true;
		o.noinactive = true;

		const gridSection = s;

		s.renderRowActions = L.bind(function(section_id) {
			const defaultButtons = form.GridSection.prototype.renderRowActions.call(gridSection, section_id, _('Edit'));

			const awakeButton = E('button', {
				'class': 'cbi-button cbi-button-action',
				'click': ui.createHandlerFn(this, function() {
					return this.handleAwake(section_id);
				})
			}, _('Awake'));

			const buttonContainer = defaultButtons.querySelector('div');
			if (buttonContainer)
				buttonContainer.insertBefore(awakeButton, buttonContainer.firstChild);

			return defaultButtons;
		}, this);

		/* Section 2: Standalone Web Access */
		const ss = m.section(form.NamedSection, 'standalone', 'standalone', _('Standalone Web Access'),
			_('Expose a dedicated lightweight port to view configured hosts and send Wake-on-LAN packets without logging into OpenWrt. Editing hosts and settings remains restricted to LuCI.'));
		ss.addremove = false;

		o = ss.option(form.DummyValue, '_status', _('Service Status'));
		o.rawhtml = false;
		o.cfgvalue = L.bind(function() {
			return '';
		}, this);
		o.renderWidget = L.bind(function() {
			return this.buildStatusElement(this.standaloneStatus);
		}, this);

		const newPwOpt = ss.option(form.Value, '_new_password', _('Access Password'),
			_('Stored securely in /etc/config/wolplus as a salted SHA-512 hash (never plaintext). Leave blank to keep the current password.'));
		newPwOpt.password = true;
		newPwOpt.rmempty = true;
		newPwOpt.placeholder = st.password_set
			? _('Leave blank to keep current password')
			: _('Enter a password (at least 6 characters)');
		newPwOpt.cfgvalue = function() { return ''; };
		newPwOpt.write = function() {};
		newPwOpt.remove = function() {};
		newPwOpt.validate = function(section_id, value) {
			if (!value)
				return true;
			if (value.length < 6)
				return _('Password must be at least 6 characters long.');
			if (value.length > 128)
				return _('Password must not exceed 128 characters.');
			if (/[\r\n\x00]/.test(value))
				return _('Password contains invalid characters.');
			return true;
		};
		this.newPwOpt = newPwOpt;

		const confirmPwOpt = ss.option(form.Value, '_confirm_password', _('Confirm Password'));
		confirmPwOpt.password = true;
		confirmPwOpt.rmempty = true;
		confirmPwOpt.placeholder = _('Re-enter new password');
		confirmPwOpt.cfgvalue = function() { return ''; };
		confirmPwOpt.write = function() {};
		confirmPwOpt.remove = function() {};
		confirmPwOpt.validate = function(section_id, value) {
			const pw = newPwOpt.formvalue(section_id) || '';
			if (!pw && !value)
				return true;
			if (pw !== (value || ''))
				return _('Passwords do not match.');
			return true;
		};
		this.confirmPwOpt = confirmPwOpt;

		o = ss.option(form.Flag, 'enabled', _('Enable Standalone Port'),
			_('Starts an isolated web service on the configured port. Requires an access password to be set first.'));
		o.default = '0';
		o.rmempty = false;
		o.validate = L.bind(function(section_id, value) {
			if (value === '1') {
				const pendingPw = this.newPwOpt.formvalue(section_id) || '';
				if (!this.standaloneStatus.password_set && !pendingPw)
					return _('Please set an access password before enabling the standalone service.');
			}
			return true;
		}, this);

		o = ss.option(form.Value, 'port', _('Listen Port'),
			_('TCP port for standalone access (1024-65535). Avoid ports already used by other services.'));
		o.default = '8099';
		o.datatype = 'range(1024,65535)';
		o.rmempty = false;

		o = ss.option(form.ListValue, 'listen_scope', _('Listen Scope'),
			_('Restricting to LAN is recommended for safety. OpenWrt firewall blocks WAN access by default unless explicitly opened.'));
		o.value('lan', _('LAN only (Recommended)'));
		o.value('all', _('All interfaces (0.0.0.0)'));
		o.default = 'lan';

		o = ss.option(form.ListValue, 'session_ttl', _('Session Timeout'),
			_('How long a standalone browser login session remains valid.'));
		o.value('1800', _('30 minutes'));
		o.value('3600', _('1 hour'));
		o.value('21600', _('6 hours'));
		o.value('86400', _('24 hours'));
		o.value('604800', _('7 days'));
		o.default = '3600';

		o = ss.option(form.Flag, 'https', _('Enable HTTPS'),
			_('Keep disabled (HTTP) for LAN-only use or behind a reverse proxy. Enable HTTPS if exposing this port directly to the internet.'));
		o.default = '0';
		o.rmempty = false;
		o.validate = L.bind(function(section_id, value) {
			if (value === '1' && !this.standaloneStatus.tls_lib_available)
				return _('Cannot enable HTTPS: no TLS library (libustream-*) is installed on this router.');
			return true;
		}, this);

		o = ss.option(form.Value, 'cert', _('HTTPS Certificate'),
			_('Path to PEM certificate file (defaults to OpenWrt uHTTPd certificate).'));
		o.depends('https', '1');
		o.default = '/etc/uhttpd.crt';
		o.placeholder = '/etc/uhttpd.crt';
		o.rmempty = false;

		o = ss.option(form.Value, 'key', _('HTTPS Private Key'),
			_('Path to PEM private key file (defaults to OpenWrt uHTTPd private key).'));
		o.depends('https', '1');
		o.default = '/etc/uhttpd.key';
		o.placeholder = '/etc/uhttpd.key';
		o.rmempty = false;

		o = ss.option(form.Button, '_clear_sessions', _('Active Sessions'),
			_('Force sign-out all currently logged-in browsers on the standalone port.'));
		o.inputtitle = _('Clear All Sessions');
		o.inputstyle = 'remove';
		o.onclick = L.bind(function() {
			return this.callClearSessions().then(function() {
				ui.addTimeLimitedNotification(null,
					E('p', {}, _('All standalone sessions have been cleared.')),
					3000, 'info');
			}).catch(function(err) {
				ui.addTimeLimitedNotification(null,
					E('p', {}, String(err)),
					5000, 'error');
			});
		}, this);

		return m.render();
	},

	refreshStatusUI() {
		return L.resolveDefault(this.callStatus(), {}).then(L.bind(function(st) {
			this.standaloneStatus = st;
			const oldEl = document.getElementById('wolplus-standalone-status');
			if (oldEl && oldEl.parentNode)
				oldEl.parentNode.replaceChild(this.buildStatusElement(st), oldEl);
		}, this));
	},

	handleSave(ev) {
		const newPw = this.newPwOpt ? (this.newPwOpt.formvalue('standalone') || '') : '';
		const confirmPw = this.confirmPwOpt ? (this.confirmPwOpt.formvalue('standalone') || '') : '';

		return this.map.parse().then(L.bind(function() {
			if (!newPw && !confirmPw)
				return;

			if (newPw.length < 6) {
				ui.addTimeLimitedNotification(null, E('p', {}, _('Password must be at least 6 characters long.')), 4000, 'error');
				return Promise.reject(new Error('invalid password'));
			}
			if (newPw.length > 128 || /[\r\n\x00]/.test(newPw)) {
				ui.addTimeLimitedNotification(null, E('p', {}, _('Password contains invalid characters.')), 4000, 'error');
				return Promise.reject(new Error('invalid password'));
			}
			if (newPw !== confirmPw) {
				ui.addTimeLimitedNotification(null, E('p', {}, _('Passwords do not match.')), 4000, 'error');
				return Promise.reject(new Error('password mismatch'));
			}

			return this.callSetPassword(newPw).then(L.bind(function(res) {
				if (!res || !res.ok) {
					const errMsg = (res && res.error) ? res.error : _('Failed to update access password.');
					ui.addTimeLimitedNotification(null, E('p', {}, _('Failed to update access password.') + ' (' + errMsg + ')'), 5000, 'error');
					return Promise.reject(new Error(errMsg));
				}

				this.standaloneStatus.password_set = true;

				const pwInput = document.getElementById('widget.cbid.wolplus.standalone._new_password');
				const cfInput = document.getElementById('widget.cbid.wolplus.standalone._confirm_password');
				if (pwInput) pwInput.value = '';
				if (cfInput) cfInput.value = '';

				ui.addTimeLimitedNotification(null, E('p', {}, _('Access password updated successfully.')), 3000, 'info');
				return this.refreshStatusUI();
			}, this));
		}, this)).then(L.bind(function() {
			return this.map.save();
		}, this));
	},

	handleAwake(section_id) {
		const name = uci.get('wolplus', section_id, 'name');
		const mac = uci.get('wolplus', section_id, 'macaddr');

		return this.callAwake(section_id).then(function(res) {
			const raw = (res && res.data) ? res.data : '';
			const ok = (res && typeof res.ok === 'boolean') ? res.ok : !/error|fail|not found|missing/i.test(raw);

			if (ok) {
				ui.addTimeLimitedNotification(null,
					E('p', {}, _('Woke up successfully') + ': ' + (name || mac || section_id)),
					3000, 'info');
			} else {
				ui.showModal(_('Wake up failed'), [
					E('p', {}, (name || mac || section_id)),
					E('pre', {
						'style': 'white-space: pre-wrap; word-break: break-all; max-height: 240px; overflow: auto;'
					}, raw),
					E('div', { 'class': 'right' }, [
						E('button', {
							'class': 'btn cbi-button',
							'click': ui.hideModal
						}, _('Close'))
					])
				]);
			}
		}).catch(function(err) {
			ui.showModal(_('Wake up failed'), [
				E('p', {}, String(err)),
				E('div', { 'class': 'right' }, [
					E('button', {
						'class': 'btn cbi-button',
						'click': ui.hideModal
					}, _('Close'))
				])
			]);
		});
	}
});
