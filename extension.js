// SPDX-License-Identifier: GPL-3.0-or-later
//
// AgentsView Tokens — panel indicator showing today's token usage as
// measured by `agentsview report usage daily`, with a modal stacked-bar
// graph of the past seven days on click.
//
// Data: one subprocess call per refresh,
//   agentsview report usage daily --since <today-6> --until <today> [--no-sync] --json
// The AgentsView daemon watches agent sources, so --no-sync (the default)
// still sees fresh data; "Sync before refresh" in preferences drops it.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

import {
    SEGMENTS,
    dateKey,
    daySegments,
    formatCompact,
    formatCount,
    formatCost,
    lastNDates,
    longDateLabel,
    normalizeDaily,
    parseDailyReport,
    shortDateLabel,
} from './usage.js';

const DAYS = 7;
const PLOT_HEIGHT = 160;
const BAR_WIDTH = 40;

class UsageDialog extends ModalDialog.ModalDialog {
    static {
        GObject.registerClass(this);
    }

    constructor(extension) {
        super({
            destroyOnClose: true,
            styleClass: 'av-dialog',
        });
        this._extension = extension;
        this._rebuild();
        this.addButton({
            label: _('Close'),
            default: true,
            key: Clutter.KEY_Escape,
            action: () => this.close(),
        });
    }

    _rebuild() {
        // ModalDialog owns contentLayout; clear and refill it on each
        // refresh so an open dialog follows new data.
        const layout = this.contentLayout;
        for (const child of [...layout.get_children()])
            layout.remove_child(child);

        const ext = this._extension;
        const days = ext._days;
        const settings = ext._settings;

        const root = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'av-dialog-root',
        });
        layout.add_child(root);

        root.add_child(new St.Label({
            text: _('Token usage — last 7 days'),
            style_class: 'av-dialog-title',
            xAlign: Clutter.ActorAlign.CENTER,
        }));

        if (ext._error && !days) {
            root.add_child(new St.Label({
                text: _('Could not load usage data.'),
                style_class: 'av-dialog-error',
                xAlign: Clutter.ActorAlign.CENTER,
            }));
            root.add_child(new St.Label({
                text: ext._error,
                style_class: 'av-dialog-error-detail',
                xAlign: Clutter.ActorAlign.CENTER,
            }));
            return;
        }

        const today = days?.at(-1);
        if (today) {
            const cost = settings.get_boolean('show-cost')
                ? ` · ${formatCost(today.costMicrodollars)}`
                : '';
            root.add_child(new St.Label({
                text: _(`${longDateLabel(today.date)}: ${formatCount(today.total)} tokens${cost}`),
                style_class: 'av-dialog-subtitle',
                xAlign: Clutter.ActorAlign.CENTER,
            }));
        }

        if (days?.length) {
            root.add_child(this._buildChart(days, settings));
            root.add_child(this._buildLegend(settings));
            root.add_child(this._buildTable(days, settings));
        }

        const updated = ext._lastUpdated
            ? new Date(ext._lastUpdated).toLocaleTimeString('en-US', {hour12: false})
            : '—';
        const footer = _(`Updated ${updated} · Source: agentsview report usage daily`);
        const footerLabel = new St.Label({
            text: ext._error ? `${footer} · Last refresh failed` : footer,
            style_class: 'av-dialog-footer',
            xAlign: Clutter.ActorAlign.CENTER,
        });
        root.add_child(footerLabel);
    }

    _buildChart(days, settings) {
        const includeCache = settings.get_boolean('include-cache');
        const max = Math.max(1, ...days.map(d => d.total));
        const chart = new St.BoxLayout({
            style_class: 'av-chart',
            xAlign: Clutter.ActorAlign.CENTER,
        });

        for (const day of days) {
            const column = new St.BoxLayout({
                orientation: Clutter.Orientation.VERTICAL,
                style_class: 'av-column',
            });
            chart.add_child(column);

            const isToday = day.key === dateKey(new Date());
            column.add_child(new St.Label({
                text: formatCompact(day.total),
                style_class: isToday ? 'av-bar-value av-today' : 'av-bar-value',
                xAlign: Clutter.ActorAlign.CENTER,
            }));

            const plot = new St.BoxLayout({
                orientation: Clutter.Orientation.VERTICAL,
                style_class: isToday ? 'av-plot av-plot-today' : 'av-plot',
                width: BAR_WIDTH,
                height: PLOT_HEIGHT,
            });
            column.add_child(plot);

            // Anchor the stack to the plot's bottom edge: a flexible
            // spacer absorbs the slack above the segments, so bars grow
            // from a common baseline instead of floating at the top.
            if (day.total > 0) {
                const spacer = new St.Widget({width: BAR_WIDTH, height: 0});
                spacer.set_expand(false, true);
                plot.add_child(spacer);
            }
            // Stack from the top down: cache read first, input last (bottom).
            const segments = daySegments(day, includeCache).slice().reverse();
            for (const seg of segments) {
                if (seg.value <= 0)
                    continue;
                const height = Math.max(2, Math.round((seg.value / max) * PLOT_HEIGHT));
                plot.add_child(new St.Widget({
                    style_class: seg.styleClass,
                    width: BAR_WIDTH,
                    height,
                }));
            }
            if (day.total <= 0)
                plot.add_child(new St.Widget({
                    style_class: 'av-plot-empty',
                    width: BAR_WIDTH,
                    height: PLOT_HEIGHT,
                }));

            column.add_child(new St.Label({
                text: shortDateLabel(day.date),
                style_class: isToday ? 'av-date-label av-today' : 'av-date-label',
                xAlign: Clutter.ActorAlign.CENTER,
            }));
        }
        return chart;
    }

    _buildLegend(settings) {
        const includeCache = settings.get_boolean('include-cache');
        const legend = new St.BoxLayout({
            style_class: 'av-legend',
            xAlign: Clutter.ActorAlign.CENTER,
        });
        for (const seg of SEGMENTS) {
            if (!includeCache && (seg.key === 'cacheCreation' || seg.key === 'cacheRead'))
                continue;
            const item = new St.BoxLayout({style_class: 'av-legend-item'});
            item.add_child(new St.Widget({
                style_class: seg.styleClass,
                width: 12,
                height: 12,
            }));
            item.add_child(new St.Label({
                text: seg.label,
                style_class: 'av-legend-label',
            }));
            legend.add_child(item);
        }
        return legend;
    }

    _buildTable(days, settings) {
        const showCost = settings.get_boolean('show-cost');
        const table = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'av-table',
        });

        const header = this._tableRow([
            {text: _('Day'), width: 110, align: Clutter.ActorAlign.START},
            {text: _('Total'), width: 110, align: Clutter.ActorAlign.END, bold: true},
            {text: _('Input'), width: 100, align: Clutter.ActorAlign.END, bold: true},
            {text: _('Output'), width: 100, align: Clutter.ActorAlign.END, bold: true},
            {text: _('Cache write'), width: 110, align: Clutter.ActorAlign.END, bold: true},
            {text: _('Cache read'), width: 110, align: Clutter.ActorAlign.END, bold: true},
            ...(showCost ? [{text: _('Cost'), width: 80, align: Clutter.ActorAlign.END, bold: true}] : []),
        ], 'av-table-header');
        table.add_child(header);

        // Newest first, matching how people scan "what happened today".
        for (const day of [...days].reverse()) {
            const isToday = day.key === dateKey(new Date());
            table.add_child(this._tableRow([
                {text: longDateLabel(day.date), width: 110, align: Clutter.ActorAlign.START, today: isToday},
                {text: formatCount(day.total), width: 110, align: Clutter.ActorAlign.END, today: isToday},
                {text: formatCount(day.inputTokens), width: 100, align: Clutter.ActorAlign.END},
                {text: formatCount(day.outputTokens), width: 100, align: Clutter.ActorAlign.END},
                {text: formatCount(day.cacheCreationTokens), width: 110, align: Clutter.ActorAlign.END},
                {text: formatCount(day.cacheReadTokens), width: 110, align: Clutter.ActorAlign.END},
                ...(showCost ? [{text: formatCost(day.costMicrodollars), width: 80, align: Clutter.ActorAlign.END}] : []),
            ], isToday ? 'av-table-row av-today-row' : 'av-table-row'));
        }
        return table;
    }

    _tableRow(cells, styleClass) {
        const row = new St.BoxLayout({style_class: styleClass});
        for (const cell of cells) {
            row.add_child(new St.Label({
                text: cell.text,
                width: cell.width,
                xAlign: cell.align,
                style_class: cell.today ? 'av-num av-today' : 'av-num',
            }));
        }
        return row;
    }
}

class TokenIndicator extends PanelMenu.Button {
    static {
        GObject.registerClass(this);
    }

    constructor(extension) {
        // No popup menu: a click opens the modal dialog instead.
        super(0.5, _('AgentsView Tokens'), false);
        this._extension = extension;
        this._settings = extension._settings;

        this._box = new St.BoxLayout({style_class: 'av-panel'});
        this.add_child(this._box);

        this._icon = new St.Icon({
            icon_name: 'chart-bar-symbolic',
            style_class: 'av-panel-icon',
            yAlign: Clutter.ActorAlign.CENTER,
        });
        this._box.add_child(this._icon);

        this._label = new St.Label({
            text: '…',
            yAlign: Clutter.ActorAlign.CENTER,
            style_class: 'av-panel-label',
        });
        this._box.add_child(this._label);
    }

    vfunc_button_press_event(event) {
        if (event.get_button() === 1) {
            this._extension._openDialog();
            return Clutter.EVENT_STOP;
        }
        return super.vfunc_button_press_event(event);
    }

    _applyToday() {
        const ext = this._extension;
        const today = ext._days?.at(-1);
        if (!today) {
            this._label.text = ext._error ? '—' : '…';
            this.tooltip_text = ext._error
                ? _('AgentsView Tokens: could not load usage data')
                : _('AgentsView Tokens: loading…');
            return;
        }
        this._label.text = formatCompact(today.total);
        const cost = this._settings.get_boolean('show-cost')
            ? ` (${formatCost(today.costMicrodollars)})`
            : '';
        this.tooltip_text = _(`Today: ${formatCount(today.total)} tokens${cost} — click for the last 7 days`);
    }
}

export default class AgentsViewTokensExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._days = null;
        this._lastUpdated = null;
        this._error = null;
        this._fetching = false;
        this._timer = null;
        this._dialog = null;
        this._cancellable = new Gio.Cancellable();

        this._indicator = new TokenIndicator(this);
        this._place();

        this._settings.connectObject(
            'changed::refresh-seconds', () => this._startTimer(),
            'changed::include-cache', () => this._onSettingsChanged(),
            'changed::show-cost', () => this._onSettingsChanged(),
            'changed::panel-position', () => this._place(),
            'changed::panel-index', () => this._place(),
            this);

        this._startTimer();
        this._refresh();
    }

    disable() {
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = null;
        }
        this._cancellable?.cancel();
        this._cancellable = null;
        this._dialog?.destroy();
        this._dialog = null;
        this._settings?.disconnectObject(this);
        this._settings = null;
        this._indicator?.destroy();
        this._indicator = null;
        this._days = null;
        this._error = null;
    }

    // addToStatusArea refuses a role that is already registered, so clear
    // the registration first; the indicator itself is reused (same pattern
    // as the Claude Usage extension's _place()).
    _place() {
        if (Main.panel.statusArea[this.uuid])
            Main.panel.statusArea[this.uuid] = null;
        Main.panel.addToStatusArea(
            this.uuid, this._indicator,
            this._settings.get_int('panel-index'),
            this._settings.get_string('panel-position'));
    }

    _startTimer() {
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = null;
        }
        const seconds = Math.max(15, this._settings.get_int('refresh-seconds'));
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            this._refresh();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _onSettingsChanged() {
        if (this._days)
            this._days = normalizeDaily(
                this._lastReport?.daily ?? [],
                lastNDates(DAYS),
                this._settings.get_boolean('include-cache'));
        this._indicator?._applyToday();
        if (this._dialog)
            this._dialog._rebuild();
    }

    _openDialog() {
        // Refresh in the background so the dialog can show last-known data
        // immediately and update when the fetch lands.
        this._refresh();
        if (this._dialog) {
            this._dialog._rebuild();
            return;
        }
        this._dialog = new UsageDialog(this);
        this._dialog.connect('destroy', () => {
            this._dialog = null;
        });
        this._dialog.open();
    }

    _refresh() {
        if (this._fetching || !this._cancellable)
            return;
        this._fetching = true;

        const dates = lastNDates(DAYS);
        const argv = [
            this._settings.get_string('agentsview-path'),
            'report', 'usage', 'daily',
            '--since', dateKey(dates[0]),
            '--until', dateKey(dates.at(-1)),
        ];
        if (!this._settings.get_boolean('sync-on-refresh'))
            argv.push('--no-sync');
        argv.push('--json');

        const subprocess = new Gio.Subprocess({
            argv,
            flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
        });
        subprocess.init(this._cancellable);
        subprocess.communicate_utf8_async(null, this._cancellable, (proc, result) => {
            this._fetching = false;
            if (!this._cancellable || this._cancellable.is_cancelled())
                return;
            try {
                const [, stdout, stderr] = proc.communicate_utf8_finish(result);
                if (!proc.get_successful()) {
                    this._error = (stderr || '').trim().split('\n').at(-1) || 'agentsview exited non-zero';
                    this._indicator?._applyToday();
                    if (this._dialog)
                        this._dialog._rebuild();
                    return;
                }
                this._lastReport = parseDailyReport(stdout);
                this._days = normalizeDaily(
                    this._lastReport.daily, lastNDates(DAYS),
                    this._settings.get_boolean('include-cache'));
                this._lastUpdated = Date.now();
                this._error = null;
                console.debug(`AgentsView Tokens: today ${formatCount(this._days.at(-1).total)} tokens (${formatCompact(this._days.at(-1).total)})`);
            } catch (e) {
                console.warn(`AgentsView Tokens: ${e.message}`);
                this._error = e.message;
            }
            this._indicator?._applyToday();
            if (this._dialog)
                this._dialog._rebuild();
        });
    }
}