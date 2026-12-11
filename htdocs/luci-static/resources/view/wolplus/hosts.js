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

	callCheckStatus: rpc.declare({
		object: 'luci.wolplus',
		method: 'check_status',
		params: ['section'],
		expect: {}
	}),

	callStatus: rpc.declare({
		object: 'luci.wolplus',
		method: 'status',
		expect: {}
	}),

	load() {
		return Promise.all([
			uci.load('wolplus'),
			L.resolveDefault(this.callHostHints(), {}),
			L.resolveDefault(this.callStatus(), {})
		]);
	},

	buildStandaloneShortcut(st) {
		if (!st || !st.running || !st.port)
			return null;

		let host = st.lan_ip || window.location.hostname;
		if (host && host.indexOf(':') >= 0 && host.charAt(0) !== '[')
			host = '[' + host + ']';

		const url = 'http://%s:%d'.format(host, st.port);

		return E('div', {
			'style': 'display:inline-flex;align-items:center;flex-wrap:wrap;gap:8px;' +
				'padding:6px 12px;border-radius:6px;background:rgba(37,99,235,0.08);font-size:13px;'
		}, [
			E('span', {
				'style': 'display:inline-block;width:8px;height:8px;border-radius:50%;background:#16a34a;'
			}),
			E('span', { 'style': 'font-weight:600;' }, _('Standalone Portal Running') + ':'),
			E('a', {
				'href': url,
				'target': '_blank',
				'rel': 'noopener noreferrer',
				'style': 'font-weight:600;text-decoration:underline;'
			}, url + ' ↗')
		]);
	},

	render(loadResults) {
		const hosts = loadResults[1] || {};
		const st = loadResults[2] || {};
		let m, s, o;

		m = new form.Map('wolplus', _('Wake on LAN +'),
			_('Manage devices on your local network and send Wake-on-LAN magic packets with one click.'));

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

		o = s.option(form.Value, 'ipaddr', _('IPv4 Address (Optional)'),
			_('Optional. Specify the device IPv4 address if it uses a static IP not present in DHCP or ARP tables.'));
		o.modalonly = true;
		o.rmempty = true;
		o.optional = true;
		o.datatype = 'ip4addr';
		o.placeholder = _('Auto-detect via ARP / DHCP');
		const seenIps = {};
		L.sortedKeys(hosts).forEach(function(mac) {
			const ipv4 = L.toArray(hosts[mac].ipaddrs || hosts[mac].ipv4)[0];
			if (ipv4 && !seenIps[ipv4]) {
				seenIps[ipv4] = true;
				const hint = hosts[mac].name || mac;
				o.value(ipv4, '%s (%s)'.format(ipv4, hint));
			}
		});

		const gridSection = s;
		if (!this.manualStatusCache)
			this.manualStatusCache = {};

		s.renderRowActions = L.bind(function(section_id) {
			const defaultButtons = form.GridSection.prototype.renderRowActions.call(gridSection, section_id, _('Edit'));

			const statusBadge = E('span', {
				'style': 'display:none;'
			});
			if (this.manualStatusCache[section_id])
				this.updateStatusBadge(statusBadge, this.manualStatusCache[section_id]);

			const awakeButton = E('button', {
				'class': 'cbi-button cbi-button-action',
				'click': ui.createHandlerFn(this, function() {
					return this.handleAwake(section_id);
				})
			}, _('Awake'));

			const checkButton = E('button', {
				'class': 'cbi-button cbi-button-neutral',
				'style': 'margin-left:4px;',
				'click': ui.createHandlerFn(this, function() {
					return this.handleCheckStatus(section_id, statusBadge);
				})
			}, _('Check Online Status'));

			const buttonContainer = defaultButtons.querySelector('div');
			if (buttonContainer) {
				const first = buttonContainer.firstChild;
				buttonContainer.insertBefore(statusBadge, first);
				buttonContainer.insertBefore(awakeButton, first);
				buttonContainer.insertBefore(checkButton, first);
			}

			return defaultButtons;
		}, this);

		const shortcutEl = this.buildStandaloneShortcut(st);

		return m.render().then(function(mapEl) {
			if (shortcutEl && mapEl) {
				const wrap = E('div', { 'style': 'margin:4px 0 14px 0;' }, [ shortcutEl ]);
				const firstSection = mapEl.querySelector('.cbi-section');
				if (firstSection)
					mapEl.insertBefore(wrap, firstSection);
				else
					mapEl.appendChild(wrap);
			}
			return mapEl;
		});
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
	},

	updateStatusBadge(badgeEl, info) {
		if (!badgeEl || !info)
			return;

		const online = !!info.online;
		const ipText = info.ip ? (' (' + info.ip + ')') : '';
		badgeEl.setAttribute('style',
			'display:inline-flex;align-items:center;gap:5px;padding:2px 8px;margin-right:6px;' +
			'border-radius:999px;font-size:12px;font-weight:600;vertical-align:middle;' +
			(online
				? 'background:rgba(22,163,74,0.14);color:#16a34a;'
				: 'background:rgba(100,116,139,0.16);color:#64748b;'));
		badgeEl.setAttribute('title', (online ? _('Online') : _('Offline')) + ipText);
		badgeEl.textContent = '';
		badgeEl.appendChild(E('span', {
			'style': 'display:inline-block;width:7px;height:7px;border-radius:50%;' +
				(online ? 'background:#16a34a;' : 'background:#94a3b8;')
		}));
		badgeEl.appendChild(document.createTextNode(online ? _('Online') : _('Offline')));
	},

	handleCheckStatus(section_id, badgeEl) {
		const name = uci.get('wolplus', section_id, 'name');
		const mac = uci.get('wolplus', section_id, 'macaddr');
		const label = name || mac || section_id;

		return this.callCheckStatus(section_id).then(L.bind(function(res) {
			if (!res || !res.ok) {
				if (res && res.error === 'section_not_found') {
					ui.addTimeLimitedNotification(null,
						E('p', {}, _('Please Save & Apply first before checking status.')),
						4000, 'warning');
					return;
				}
				const errText = (res && (res.data || res.error)) ? String(res.data || res.error) : _('Status check failed');
				ui.addTimeLimitedNotification(null,
					E('p', {}, _('Status check failed') + ': ' + label + ' (' + errText + ')'),
					4000, 'error');
				return;
			}

			const online = !!res.online;
			const ipSuffix = res.ip ? (' (' + res.ip + ')') : '';
			const info = { online: online, ip: res.ip || '', reason: res.reason || '' };
			this.manualStatusCache[section_id] = info;
			this.updateStatusBadge(badgeEl, info);

			let msg;
			if (online) {
				msg = _('Device is online') + ': ' + label + ipSuffix;
			} else if (res.reason === 'no_ip') {
				msg = _('Device appears offline (no IP found in ARP/DHCP)') + ': ' + label;
			} else {
				msg = _('Device is offline') + ': ' + label + ipSuffix;
			}

			ui.addTimeLimitedNotification(null,
				E('p', {}, msg),
				3500, online ? 'info' : 'notice');
		}, this)).catch(function(err) {
			ui.addTimeLimitedNotification(null,
				E('p', {}, _('Status check failed') + ': ' + String(err)),
				4000, 'error');
		});
	}
});
