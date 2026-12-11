# Copyright (C) 2016 Openwrt.org
#
# This is free software, licensed under the Apache License, Version 2.0 .
#

include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-wolplus
PKG_VERSION:=1.3
PKG_RELEASE:=10
PKG_LICENSE:=Apache-2.0
PKG_MAINTAINER:=sundaqiang

LUCI_TITLE:=LuCI support for wolplus From sundaqiang
LUCI_DEPENDS:=+luci-base +etherwake +rpcd +ucode +ucode-mod-fs +ucode-mod-uci +uhttpd +openssl-util
LUCI_PKGARCH:=all

include $(TOPDIR)/feeds/luci/luci.mk

# 包安装/升级后修复脚本权限、初始化配置并重载服务（兼容 opkg/.ipk 与 apk/.apk）
define Package/$(PKG_NAME)/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0

chmod 0755 /usr/share/rpcd/ucode/luci.wolplus 2>/dev/null
chmod 0755 /usr/share/wolplus/www/cgi-bin/api 2>/dev/null
chmod 0755 /etc/init.d/wolplus 2>/dev/null

[ -f /etc/config/wolplus ] || touch /etc/config/wolplus
if ! uci -q get wolplus.standalone >/dev/null 2>&1; then
	uci -q set wolplus.standalone=standalone
	uci -q set wolplus.standalone.enabled='0'
	uci -q set wolplus.standalone.port='8099'
	uci -q set wolplus.standalone.listen_scope='lan'
	uci -q set wolplus.standalone.session_ttl='300'
	uci -q commit wolplus
else
	uci -q delete wolplus.standalone.https
	uci -q delete wolplus.standalone.cert
	uci -q delete wolplus.standalone.key
	case "$$(uci -q get wolplus.standalone.session_ttl)" in
		60|300|900|1800|3600|21600) ;;
		*) uci -q set wolplus.standalone.session_ttl='300' ;;
	esac
	uci -q commit wolplus
fi
chmod 0600 /etc/config/wolplus 2>/dev/null

rm -f /www/luci-static/resources/view/wolplus.js 2>/dev/null
rm -f /tmp/luci-indexcache.*
rm -rf /tmp/luci-modulecache/

# 重定向标准输入输出，避免 OpenWrt 25.12 apk 在 post-install 阶段因后台进程继承 fd 而阻塞
/etc/init.d/wolplus enable </dev/null >/dev/null 2>&1
/etc/init.d/wolplus reload </dev/null >/dev/null 2>&1
/etc/init.d/rpcd reload </dev/null >/dev/null 2>&1
exit 0
endef

define Package/$(PKG_NAME)/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0

/etc/init.d/wolplus stop </dev/null >/dev/null 2>&1
/etc/init.d/wolplus disable </dev/null >/dev/null 2>&1
rm -rf /tmp/wolplus_run 2>/dev/null
exit 0
endef

# call BuildPackage - OpenWrt buildroot signature
