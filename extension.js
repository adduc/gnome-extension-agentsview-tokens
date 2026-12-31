// SPDX-License-Identifier: GPL-3.0-or-later
//
// AgentsView Tokens — panel indicator showing today's token usage as
// measured by `agentsview report usage daily`, with a popup stacked-bar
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
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {
    dateKey,
    formatCompact,
    formatCount,
    lastNDates,
    normalizeDaily,
    parseDailyReport,
    rankModels,
    shortDateLabel,
} from './usage.js';

const DAYS = 7;
const PLOT_HEIGHT = 160;
const BAR_WIDTH = 40;

class TokenIndicator extends PanelMenu.Button {
    static {
        GObject.registerClass(this);
    }

    constructor(extension) {
        // Menu enabled: a click opens the popup anchored to the indicator.
        // (Third argument is dontCreateMenu in Shell 51.)
        super(0.5, _('AgentsView Tokens'), false);
        this._extension = extension;
        this._settings = extension._settings;

        this._box = new St.BoxLayout({style_class: 'av-panel'});
        this.add_child(this._box);

        // Icon-only indicator: the popup carries the numbers.
        // AgentsView's own favicon (icons/agentsview.png, rasterized
        // from the portal's /favicon.svg) as a CSS background image —
        // St.Icon has no file-path loading in this build.
        this._icon = new St.Widget({
            style_class: 'av-panel-icon',
            yAlign: Clutter.ActorAlign.CENTER,
        });
        this._box.add_child(this._icon);

        // One non-reactive menu item holds the whole popup body; its
        // content is rebuilt on open and whenever fresh data lands.
        const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        this._popupRoot = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'av-popup',
            x_expand: true,
        });
        item.add_child(this._popupRoot);
        this.menu.addMenuItem(item);

        // Floating "Updated ..." tooltip for the refresh button,
        // added to Main.uiGroup so it overlays the popup instead of
        // taking layout space in the header (which would shift the
        // title). St has no tooltip support in this build.
        this._updatedTooltip = new St.Label({
            style_class: 'av-updated-tooltip',
            visible: false,
        });
        Main.uiGroup.add_child(this._updatedTooltip);
        this._hoverCount = 0;

        // Floating tooltip for individual chart segments, using
        // the same Main.uiGroup overlay approach as the updated
        // tooltip above: St has no tooltip support in this build.
        // Three plain labels in a small box: bold date, model
        // name (in the segment color), then the count. St.Label
        // has no markup support in this build (no
        // set_use_markup/set_markup/use_markup anywhere in its
        // prototype chain), so styling is done per-label instead.
        this._segmentTooltip = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'av-segment-tooltip',
            visible: false,
        });
        this._segmentTipDate = new St.Label({
            style_class: 'av-segment-tooltip-date',
            xAlign: Clutter.ActorAlign.CENTER,
        });
        this._segmentTipName = new St.Label({xAlign: Clutter.ActorAlign.CENTER});
        this._segmentTipValue = new St.Label({xAlign: Clutter.ActorAlign.CENTER});
        this._segmentTooltip.add_child(this._segmentTipDate);
        this._segmentTooltip.add_child(this._segmentTipName);
        this._segmentTooltip.add_child(this._segmentTipValue);
        Main.uiGroup.add_child(this._segmentTooltip);

        this.menu.connect('open-state-changed', (_menu, open) => {
            if (!open) {
                this._hoverCount = 0;
                this._updatedTooltip.hide();
                this._segmentTooltip.hide();
                return;
            }
            this._rebuild();
            if (this._settings.get_boolean('refresh-on-open'))
                this._extension._refresh();
        });
    }

    destroy() {
        this._hoverCount = 0;
        this._updatedTooltip?.destroy();
        this._segmentTooltip?.destroy();
        super.destroy();
    }

    _showUpdatedTooltip() {
        if (++this._hoverCount > 1)
            return;
        const ext = this._extension;
        this._updatedTooltip.text = ext._lastUpdated
            ? _(`Updated ${new Date(ext._lastUpdated).toLocaleTimeString('en-US', {hour12: false})}`)
            : _('Not yet updated');
        const button = this._refreshButton;
        if (!button || !button.mapped)
            return;
        this._positionAbove(this._updatedTooltip, button);
    }

    _showSegmentTooltip(widget, seg, day) {
        if (!widget.mapped)
            return;
        // Bold date, model in its segment color, then the count
        // in the same compact form as the labels above the bars.
        this._segmentTipDate.text = shortDateLabel(day.date);
        this._segmentTipName.text = seg.name;
        this._segmentTipName.style = `color: ${seg.color};`;
        this._segmentTipValue.text = `${formatCompact(seg.value)} tokens`;
        this._positionAbove(this._segmentTooltip, widget);
    }

    _hideSegmentTooltip() {
        this._segmentTooltip.hide();
    }

    // Center a floating tooltip above `actor` (below it when there
    // is no room above). The tooltip was added to Main.uiGroup at
    // enable time, before the popup existed, so the popup would
    // paint over it; raise it above all siblings (Clutter here has
    // no raise_top()).
    _positionAbove(tooltip, actor) {
        const [x, y] = actor.get_transformed_position();
        const box = actor.get_allocation_box();
        const tw = tooltip.get_preferred_width(-1)[1];
        const th = tooltip.get_preferred_height(-1)[1];
        let ty = y - th - 4;
        if (ty < 0)
            ty = y + (box.y2 - box.y1) + 4;
        tooltip.set_position(
            Math.round(x + ((box.x2 - box.x1) - tw) / 2), Math.round(ty));
        tooltip.get_parent().set_child_above_sibling(tooltip, null);
        tooltip.show();
    }

    _hideUpdatedTooltip() {
        this._hoverCount = Math.max(0, this._hoverCount - 1);
        if (this._hoverCount === 0)
            this._updatedTooltip.hide();
    }

    _applyToday() {
        const ext = this._extension;
        const today = ext._days?.at(-1);
        if (!today) {
            this.tooltip_text = ext._error
                ? _('AgentsView Tokens: could not load usage data')
                : _('AgentsView Tokens: loading…');
            return;
        }
        this.tooltip_text = _(`Today: ${formatCount(today.total)} tokens — click for the last 7 days`);
    }

    _rebuild() {
        const root = this._popupRoot;
        for (const child of [...root.get_children()])
            root.remove_child(child);

        const ext = this._extension;
        const days = ext._days;

        // Title row: centered title with a settings button at the
        // upper left corner and a refresh button at the upper
        // right. St has no tooltip support in this build, so the
        // last-updated time shows as a floating overlay (see
        // _showUpdatedTooltip) on hover.
        this._hoverCount = 0;
        this._updatedTooltip.hide();
        this._segmentTooltip.hide();
        const header = new St.BoxLayout({style_class: 'av-popup-header'});
        // St.Button also has no icon-size control (neither the
        // property nor the CSS reaches its internal icon), so use
        // an explicit St.Icon child sized to match the 1.2em title.
        // Hover/pressed states are driven from JS (style classes
        // in stylesheet.css) rather than relying on St.Button's
        // :hover/:active handling, which is unreliable in this
        // build. Press/release handlers propagate so the button's
        // own 'clicked' emission is unaffected.
        const wireHeaderButton = (button, icon, {onEnter, onLeave} = {}) => {
            for (const actor of [button, icon]) {
                actor.connect('enter-event', () => {
                    button.add_style_class_name('av-header-btn-hover');
                    onEnter?.();
                    return Clutter.EVENT_STOP;
                });
                actor.connect('leave-event', () => {
                    button.remove_style_class_name('av-header-btn-hover');
                    button.remove_style_class_name('av-header-btn-active');
                    onLeave?.();
                    return Clutter.EVENT_STOP;
                });
            }
            button.connect('button-press-event', () => {
                button.add_style_class_name('av-header-btn-active');
                return Clutter.EVENT_PROPAGATE;
            });
            button.connect('button-release-event', () => {
                button.remove_style_class_name('av-header-btn-active');
                return Clutter.EVENT_PROPAGATE;
            });
        };
        const settingsButton = new St.Button({style_class: 'av-header-btn'});
        const settingsIcon = new St.Icon({
            icon_name: 'preferences-system-symbolic',
            icon_size: 18,
            style_class: 'av-header-icon',
        });
        settingsButton.add_child(settingsIcon);
        settingsButton.connect('clicked', () => {
            this.menu.close();
            this._extension.openPreferences();
        });
        wireHeaderButton(settingsButton, settingsIcon);
        header.add_child(settingsButton);
        header.add_child(new St.Label({
            text: _('Token usage — last 7 days'),
            style_class: 'av-popup-title',
            xAlign: Clutter.ActorAlign.CENTER,
            x_expand: true,
        }));
        const refreshButton = new St.Button({style_class: 'av-header-btn'});
        const refreshIcon = new St.Icon({
            icon_name: 'view-refresh-symbolic',
            icon_size: 18,
            style_class: 'av-header-icon',
        });
        refreshButton.add_child(refreshIcon);
        refreshButton.connect('clicked', () => this._extension._refresh());
        this._refreshButton = refreshButton;
        wireHeaderButton(refreshButton, refreshIcon, {
            onEnter: () => this._showUpdatedTooltip(),
            onLeave: () => this._hideUpdatedTooltip(),
        });
        header.add_child(refreshButton);
        root.add_child(header);

        if (ext._error && !days) {
            root.add_child(new St.Label({
                text: _('Could not load usage data.'),
                style_class: 'av-popup-error',
                xAlign: Clutter.ActorAlign.CENTER,
            }));
            root.add_child(new St.Label({
                text: ext._error,
                style_class: 'av-popup-error-detail',
                xAlign: Clutter.ActorAlign.CENTER,
            }));
            return;
        }

        if (days?.length) {
            root.add_child(this._buildChart(days));
            root.add_child(this._buildLegend(days));
        }

    }

    _buildChart(days) {
        // One global model order (by 7-day total) so each model's color
        // and stack position is consistent across all seven days.
        const ranked = rankModels(days);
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

            const segments = ranked
                .map(model => ({...model, value: day.models?.find(m => m.name === model.name)?.value ?? 0}))
                .filter(seg => seg.value > 0)
                .map(seg => ({
                    name: seg.name,
                    value: seg.value,
                    color: seg.color,
                    height: Math.max(2, Math.round((seg.value / max) * PLOT_HEIGHT)),
                }));
            if (day.total > 0) {
                // Anchor the stack to the plot's bottom edge: a spacer
                // sized to the slack above the segments, so bars grow
                // from a common baseline instead of floating at the top.
                const slack = Math.max(0,
                    PLOT_HEIGHT - segments.reduce((sum, seg) => sum + seg.height, 0));
                plot.add_child(new St.Widget({width: BAR_WIDTH, height: slack}));
            }
            for (const seg of segments) {
                const widget = new St.Widget({
                    style: `background-color: ${seg.color};`,
                    width: BAR_WIDTH,
                    height: seg.height,
                    reactive: true,
                });
                widget.connect('enter-event', () => {
                    this._showSegmentTooltip(widget, seg, day);
                    return Clutter.EVENT_STOP;
                });
                widget.connect('leave-event', () => {
                    this._hideSegmentTooltip();
                    return Clutter.EVENT_STOP;
                });
                plot.add_child(widget);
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

    _buildLegend(days) {
        const ranked = rankModels(days);
        const buildItem = model => {
            const item = new St.BoxLayout({style_class: 'av-legend-item'});
            item.add_child(new St.Widget({
                style: `background-color: ${model.color};`,
                width: 12,
                height: 12,
            }));
            item.add_child(new St.Label({
                text: model.name,
                style_class: 'av-legend-label',
            }));
            return item;
        };
        const items = ranked.map(buildItem);
        // Fixed column widths (widest entry per column), cells
        // left-aligned, table centered as a block — the St analogue
        // of an HTML table with `margin: 0 auto`. (This build's St
        // exposes no GridLayout/Table.)
        const colWidths = [0, 0];
        items.forEach((item, i) => {
            colWidths[i % 2] = Math.max(colWidths[i % 2], item.get_preferred_width(-1)[1]);
        });
        items.forEach((item, i) => { item.width = colWidths[i % 2]; });
        const tableWidth = colWidths[0] + 16 + colWidths[1];
        const legend = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'av-legend',
            x_expand: true,
        });
        for (let i = 0; i < items.length; i += 2) {
            const row = new St.BoxLayout({
                style_class: 'av-legend-row',
                width: tableWidth,
                xAlign: Clutter.ActorAlign.CENTER,
            });
            for (const item of items.slice(i, i + 2))
                row.add_child(item);
            legend.add_child(row);
        }
        return legend;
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
        this._cancellable = new Gio.Cancellable();

        this._indicator = new TokenIndicator(this);
        this._place();

        this._settings.connectObject(
            'changed::auto-refresh', () => this._startTimer(),
            'changed::refresh-seconds', () => this._startTimer(),
            'changed::include-cache', () => this._onSettingsChanged(),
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
        if (!this._settings.get_boolean('auto-refresh'))
            return;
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
        if (this._indicator?.menu.isOpen)
            this._indicator._rebuild();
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
                    if (this._indicator?.menu.isOpen)
                        this._indicator._rebuild();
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
            if (this._indicator?.menu.isOpen)
                this._indicator._rebuild();
        });
    }
}