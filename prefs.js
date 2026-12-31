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

        const refreshGroup = new Adw.PreferencesGroup({
            title: _('Refresh'),
        });
        page.add(refreshGroup);

        const autoRefresh = new Adw.SwitchRow({
            title: _('Auto-refresh'),
            subtitle: _('Poll AgentsView in the background on a timer'),
        });
        settings.bind('auto-refresh', autoRefresh, 'active', Gio.SettingsBindFlags.DEFAULT);
        refreshGroup.add(autoRefresh);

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
        // The interval only matters while auto-refresh is on.
        settings.bind('auto-refresh', refreshRow, 'sensitive', Gio.SettingsBindFlags.DEFAULT);
        // AdwSpinRow has no 'value-changed' signal of its own; its
        // value changes are reported by the underlying GtkAdjustment.
        adjustment.connect('value-changed', () => {
            settings.set_int('refresh-seconds', Math.round(adjustment.get_value()));
        });
        refreshRow.set_value(settings.get_int('refresh-seconds'));
        refreshGroup.add(refreshRow);

        const refreshOnOpen = new Adw.SwitchRow({
            title: _('Refresh on open'),
            subtitle: _('Fetch fresh data when the popup is opened (the alternative to auto-refresh)'),
        });
        settings.bind('refresh-on-open', refreshOnOpen, 'active', Gio.SettingsBindFlags.DEFAULT);
        refreshGroup.add(refreshOnOpen);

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

        // Gtk.StringList takes no array argument in GJS (passing one
        // throws "No property 0 on GtkStringList"); build it empty
        // and append each label.
        const positionModel = new Gtk.StringList();
        [_('Left'), _('Center'), _('Right')].forEach(label => positionModel.append(label));
        const positionRow = new Adw.ComboRow({
            title: _('Panel box'),
            model: positionModel,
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