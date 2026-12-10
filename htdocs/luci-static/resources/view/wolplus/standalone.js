'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require ui';

return view.extend({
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
			let host = (st.listen_scope === 'all')
				? (window.location.hostname || st.lan_ip)
				: (st.lan_ip || window.location.hostname);
			if (host && host.indexOf(':') >= 0 && host.charAt(0) !== '[')
				host = '[' + host + ']';
			const url = 'http://%s:%d'.format(host, st.port);
			nodes.push(E('div', {}, [
				_('Access URL') + ': ',
				E('a', {
					'href': url,
					'target': '_blank',
					'rel': 'noopener noreferrer',
					'style': 'font-weight:600;'
				}, url + ' ↗')
			]));
		} else if (st.enabled && !pwSet) {
			nodes.push(E('div', { 'style': 'color:#b45309;' },
				_('Standalone service is enabled, but will not start until an access password is set.')));
		}

		return E('div', { 'id': 'wolplus-standalone-status' }, nodes);
	},

	render(loadResults) {
		const st = loadResults[1] || {};
		this.standaloneStatus = st;

		if (st.enabled && st.password_set && !st.running) {
			setTimeout(L.bind(function() {
				this.refreshStatusUI();
			}, this), 1500);
		}

		if (!uci.get('wolplus', 'standalone'))
			uci.add('wolplus', 'standalone', 'standalone');

		let m, ss, o;

		m = new form.Map('wolplus', _('Wake on LAN +'),
			_('Expose a dedicated lightweight port to view configured hosts and send Wake-on-LAN packets without logging into OpenWrt. Editing hosts and settings remains restricted to LuCI.'));
		this.map = m;

		ss = m.section(form.NamedSection, 'standalone', 'standalone', _('Standalone Web Access'));
		ss.addremove = false;

		/* 1. Service Status */
		o = ss.option(form.DummyValue, '_status', _('Service Status'));
		o.rawhtml = false;
		o.cfgvalue = function() { return ''; };
		o.renderWidget = L.bind(function() {
			return this.buildStatusElement(this.standaloneStatus);
		}, this);

		/* 2. Enable Standalone Port */
		const enabledOpt = ss.option(form.Flag, 'enabled', _('Enable Standalone Port'),
			_('Starts an isolated web service on the configured port. Requires an access password to be set first.'));
		enabledOpt.default = '0';
		enabledOpt.rmempty = false;
		enabledOpt.validate = L.bind(function(section_id, value) {
			if (value === '1') {
				const pendingPw = this.newPwOpt ? (this.newPwOpt.formvalue(section_id) || '') : '';
				if (!this.standaloneStatus.password_set && !pendingPw)
					return _('Please set an access password before enabling the standalone service.');
			}
			return true;
		}, this);
		this.enabledOpt = enabledOpt;

		/* 3. Listen Port */
		o = ss.option(form.Value, 'port', _('Listen Port'),
			_('TCP port for standalone access (1024-65535). Avoid ports already used by other services.'));
		o.default = '8099';
		o.datatype = 'range(1024,65535)';
		o.rmempty = false;

		/* 4. Listen Scope */
		o = ss.option(form.ListValue, 'listen_scope', _('Listen Scope'),
			_('Restricting to LAN is recommended for safety. OpenWrt firewall blocks WAN access by default unless explicitly opened.'));
		o.value('lan', _('LAN only (Recommended)'));
		o.value('all', _('All interfaces (0.0.0.0)'));
		o.default = 'lan';

		/* 5. Session Timeout */
		o = ss.option(form.ListValue, 'session_ttl', _('Session Timeout'),
			_('How long a standalone browser login session remains valid.'));
		o.value('60', _('1 minute'));
		o.value('300', _('5 minutes'));
		o.value('900', _('15 minutes'));
		o.value('1800', _('30 minutes'));
		o.value('3600', _('1 hour'));
		o.value('21600', _('6 hours'));
		o.default = '300';

		/* 6. Access Password */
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
		newPwOpt.validate = L.bind(function(section_id, value) {
			if (!this._revalidating) {
				this._revalidating = true;
				try {
					if (this.enabledOpt) {
						const enEl = this.enabledOpt.getUIElement(section_id);
						if (enEl && typeof enEl.triggerValidation === 'function')
							enEl.triggerValidation();
					}
					if (this.confirmPwOpt) {
						const cfEl = this.confirmPwOpt.getUIElement(section_id);
						if (cfEl && typeof cfEl.triggerValidation === 'function')
							cfEl.triggerValidation();
					}
				} finally {
					this._revalidating = false;
				}
			}
			if (!value)
				return true;
			if (value.length < 6)
				return _('Password must be at least 6 characters long.');
			if (value.length > 128)
				return _('Password must not exceed 128 characters.');
			if (/[\r\n\x00]/.test(value))
				return _('Password contains invalid characters.');
			return true;
		}, this);
		this.newPwOpt = newPwOpt;

		/* 7. Confirm Password */
		const confirmPwOpt = ss.option(form.Value, '_confirm_password', _('Confirm Password'));
		confirmPwOpt.password = true;
		confirmPwOpt.rmempty = true;
		confirmPwOpt.placeholder = _('Re-enter new password');
		confirmPwOpt.cfgvalue = function() { return ''; };
		confirmPwOpt.write = function() {};
		confirmPwOpt.remove = function() {};
		confirmPwOpt.validate = L.bind(function(section_id, value) {
			const pw = this.newPwOpt ? (this.newPwOpt.formvalue(section_id) || '') : '';
			if (!pw && !value)
				return true;
			if (pw !== (value || ''))
				return _('Passwords do not match.');
			return true;
		}, this);
		this.confirmPwOpt = confirmPwOpt;

		/* 8. Active Sessions */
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
	}
});
