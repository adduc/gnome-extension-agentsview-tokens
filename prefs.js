// SPDX-License-Identifier: GPL-3.0-or-later

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class AgentsViewTokensPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: _('AgentsView Tokens'),
            icon_name: 'chart-bar-symbolic',
        });
        window.add(page);

        const displayGroup = new Adw.PreferencesGroup({
            title: _('Display'),
        });
        page.add(displayGroup);

        const includeCache = new Adw.SwitchRow({
            title: _('Count cache tokens'),
            subtitle: _('Include cache creation and cache read tokens in daily totals'),
        });
        settings.bind('include-cache', includeCache, 'active', Gio.SettingsBindFlags.DEFAULT);
        displayGroup.add(includeCache);

        const showCost = new Adw.SwitchRow({
            title: _('Show cost'),
            subtitle: _('Show the estimated daily cost in the dialog and tooltip'),
        });
        settings.bind('show-cost', showCost, 'active', Gio.SettingsBindFlags.DEFAULT);
        displayGroup.add(showCost);

        const refreshGroup = new Adw.PreferencesGroup({
            title: _('Refresh'),
        });
        page.add(refreshGroup);

        const adjustment = new Gtk.Adjustment({
            lower: 15,
            upper: 3600,
            step_increment: 5,
            page_increment: 30,
        });
        const refreshRow = new Adw.SpinRow({
            title: _('Refresh interval'),
            subtitle: _('Seconds between AgentsView polls'),
            adjustment,
        });
        refreshRow.connect('value-changed', () => {
            settings.set_int('refresh-seconds', Math.round(refreshRow.get_value()));
        });
        refreshRow.set_value(settings.get_int('refresh-seconds'));
        refreshGroup.add(refreshRow);

        const syncRow = new Adw.SwitchRow({
            title: _('Sync before refresh'),
            subtitle: _('Ask AgentsView to sync agent sources before each query (the daemon watches sources by default)'),
        });
        settings.bind('sync-on-refresh', syncRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        refreshGroup.add(syncRow);

        const commandGroup = new Adw.PreferencesGroup({
            title: _('Command'),
        });
        page.add(commandGroup);

        const pathRow = new Adw.EntryRow({
            title: _('AgentsView executable'),
            text: settings.get_string('agentsview-path'),
        });
        pathRow.connect('changed', () => {
            settings.set_string('agentsview-path', pathRow.get_text());
        });
        commandGroup.add(pathRow);

        const panelGroup = new Adw.PreferencesGroup({
            title: _('Panel'),
        });
        page.add(panelGroup);

        const positionRow = new Adw.ComboRow({
            title: _('Panel box'),
            model: new Gtk.StringList([
                _('Left'),
                _('Center'),
                _('Right'),
            ]),
        });
        const positions = ['left', 'center', 'right'];
        positionRow.set_selected(positions.indexOf(settings.get_string('panel-position')));
        positionRow.connect('notify::selected', () => {
            const selected = positions[positionRow.get_selected()];
            if (selected)
                settings.set_string('panel-position', selected);
        });
        panelGroup.add(positionRow);
    }
}