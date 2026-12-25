import AppKit

/// The panel's title bar chrome: its accessory buttons and menus, and the
/// hover tracking that reveals and hides them.
extension WidgetPanelController {
    func addCompactAccessories(to panel: NSPanel) {
        let volumeButton = NSButton(
            image: volumeButtonImage,
            target: self,
            action: #selector(showOutputVolumeMenu(_:))
        )
        volumeButton.bezelStyle = .texturedRounded
        volumeButton.controlSize = .small
        volumeButton.imagePosition = .imageOnly
        volumeButton.toolTip = "Output volume"
        self.volumeButton = volumeButton
        updateVolumeButton()

        let addButton = NSButton(
            image: NSImage(systemSymbolName: "plus", accessibilityDescription: "Add widget") ?? NSImage(),
            target: self,
            action: #selector(showAddWidgetMenu(_:))
        )
        addButton.bezelStyle = .texturedRounded
        addButton.controlSize = .small
        addButton.imagePosition = .imageOnly
        addButton.toolTip = "Add widget"

        let arrangeButton = NSButton(
            image: NSImage(systemSymbolName: "square.grid.2x2", accessibilityDescription: "Arrange widgets") ?? NSImage(),
            target: self,
            action: #selector(showArrangeWidgetsMenu(_:))
        )
        arrangeButton.bezelStyle = .texturedRounded
        arrangeButton.controlSize = .small
        arrangeButton.imagePosition = .imageOnly
        arrangeButton.toolTip = "Arrange widgets"

        let controls = NSStackView(views: [volumeButton, addButton, arrangeButton])
        controls.orientation = .horizontal
        controls.alignment = .centerY
        controls.spacing = 6
        controls.frame.size = controls.fittingSize
        let accessory = NSTitlebarAccessoryViewController()
        accessory.view = controls
        accessory.layoutAttribute = .right
        panel.addTitlebarAccessoryViewController(accessory)
        titlebarChrome.controls = controls
    }

    @objc private func showOutputVolumeMenu(_ sender: NSButton) {
        let volume = UserDefaults.standard.double(forKey: DashboardSettingKeys.outputVolume)
        let menu = NSMenu(title: "Output Volume")
        for preset in DashboardAudioSettings.presets {
            let item = NSMenuItem(title: preset.label, action: #selector(setOutputVolume(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = preset.volume
            item.state = volume == preset.volume ? .on : .off
            menu.addItem(item)
        }
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: sender.bounds.maxY + 4), in: sender)
    }

    @objc private func setOutputVolume(_ sender: NSMenuItem) {
        guard let volume = sender.representedObject as? Double else { return }
        onOutputVolumeChanged?(volume)
    }

    private var volumeButtonImage: NSImage {
        let volume = UserDefaults.standard.double(forKey: DashboardSettingKeys.outputVolume)
        let symbol = volume == 0 ? "speaker.slash.fill" : volume < 0.5 ? "speaker.wave.1.fill" : "speaker.wave.2.fill"
        return NSImage(systemSymbolName: symbol, accessibilityDescription: "Output volume") ?? NSImage()
    }

    func updateVolumeButton() {
        volumeButton?.image = volumeButtonImage
        let volume = UserDefaults.standard.double(forKey: DashboardSettingKeys.outputVolume)
        let label = "Output volume: \(DashboardAudioSettings.label(for: volume))"
        volumeButton?.toolTip = label
        volumeButton?.setAccessibilityLabel(label)
    }

    @objc private func showAddWidgetMenu(_ sender: NSButton) {
        let menu = WidgetMenu.makePanelMenu(
            options: widgetCreationOptions,
            target: self,
            displayAction: #selector(requestDisplayPreview),
            widgetAction: #selector(requestWidgetCreation(_:))
        )
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: sender.bounds.maxY + 4), in: sender)
    }

    @objc private func requestWidgetCreation(_ sender: NSMenuItem) {
        onWidgetCreationRequested?(sender.tag)
    }

    @objc private func requestDisplayPreview() { onDisplayPreviewRequested?() }

    @objc private func showArrangeWidgetsMenu(_ sender: NSButton) {
        let menu = NSMenu(title: "Arrange Widgets")
        let layouts: [(title: String, layout: WidgetPanelLayout)] = [
            ("Freeform", .freeform),
            ("Arrange in Row", .row),
            ("Arrange in Column", .column)
        ]
        for itemLayout in layouts where hasMultipleVisiblePanels() {
            let item = NSMenuItem(title: itemLayout.title, action: #selector(requestLayout(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = itemLayout.layout.rawValue
            menu.addItem(item)
        }
        addSnapItems(to: menu)
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: sender.bounds.maxY + 4), in: sender)
    }

    /// Position presets for this widget alone, below the layouts that move every widget.
    func addSnapItems(to menu: NSMenu) {
        if !menu.items.isEmpty { menu.addItem(.separator()) }
        let header = NSMenuItem(title: "Move This Widget", action: nil, keyEquivalent: "")
        header.isEnabled = false
        menu.addItem(header)
        for (index, group) in WindowSnapPreset.groups.enumerated() {
            if index > 0 { menu.addItem(.separator()) }
            for preset in group {
                let item = NSMenuItem(title: preset.title, action: #selector(requestSnap(_:)), keyEquivalent: "")
                item.target = self
                item.representedObject = preset.rawValue
                menu.addItem(item)
            }
        }
    }

    @objc private func requestSnap(_ sender: NSMenuItem) {
        guard let raw = sender.representedObject as? String, let preset = WindowSnapPreset(rawValue: raw) else { return }
        onSnapRequested?(preset)
    }

    @objc private func requestLayout(_ sender: NSMenuItem) {
        guard let rawLayout = sender.representedObject as? String,
              let layout = WidgetPanelLayout(rawValue: rawLayout)
        else { return }
        onLayoutRequested?(layout)
    }
}

/// Title bar chrome shared by widget panels and the Display preview: a header
/// backdrop behind the window buttons and accessory controls, revealed on
/// hover and hidden 2 s after the pointer leaves (always shown with VoiceOver).
/// The tracking area's owner receives the mouse events and forwards them to
/// `reveal()` and `scheduleHide()`.
@MainActor
final class TitlebarChrome {
    let background = NonInteractiveVisualEffectView()
    var controls: NSView?
    var onVisibilityChanged: (@MainActor () -> Void)?
    private(set) var isVisible = false
    private weak var window: NSWindow?
    private var trackingArea: NSTrackingArea?
    private var hideGeneration = 0

    func install(on panel: NSPanel, trackingOwner: AnyObject) {
        window = panel
        guard let frameView = panel.contentView?.superview else { return }
        if let titlebarView = panel.standardWindowButton(.closeButton)?.superview {
            background.material = .headerView
            // The clear panel has no content beneath its title bar to blend with.
            background.blendingMode = .behindWindow
            background.state = .active
            background.wantsLayer = true
            background.layer?.cornerRadius = 10
            background.layer?.cornerCurve = .continuous
            background.layer?.masksToBounds = true
            background.setAccessibilityElement(false)
            background.frame = titlebarView.bounds
            background.autoresizingMask = [.width, .height]
            titlebarView.addSubview(background, positioned: .below, relativeTo: nil)
        }
        if let trackingArea { frameView.removeTrackingArea(trackingArea) }
        let area = NSTrackingArea(
            rect: .zero,
            options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: trackingOwner,
            userInfo: nil
        )
        frameView.addTrackingArea(area)
        trackingArea = area
    }

    func reveal() {
        hideGeneration += 1
        setVisible(true)
    }

    func scheduleHide() {
        hideGeneration += 1
        let generation = hideGeneration
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            guard let self, self.hideGeneration == generation, !self.pointerIsInPanel else { return }
            self.setVisible(false)
        }
    }

    private var pointerIsInPanel: Bool {
        guard let panel = window, panel.isVisible else { return false }
        return panel.frame.contains(NSEvent.mouseLocation)
    }

    private func setVisible(_ visible: Bool) {
        guard let panel = window else { return }
        let effectiveVisibility = visible || NSWorkspace.shared.isVoiceOverEnabled
        guard isVisible != effectiveVisibility else { return }
        isVisible = effectiveVisibility
        onVisibilityChanged?()
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true

        let buttons = [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton]
            .compactMap { panel.standardWindowButton($0) }
        let views: [NSView] = buttons.map { $0 as NSView } + [controls].compactMap { $0 } + [background]
        views.forEach { $0.isHidden = false }
        let targetAlpha: CGFloat = effectiveVisibility ? 1 : 0
        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            views.forEach { $0.alphaValue = targetAlpha }
        } else {
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.16
                views.forEach { $0.animator().alphaValue = targetAlpha }
            }
        }

        guard !effectiveVisibility else { return }
        let generation = hideGeneration
        Task { @MainActor [weak self] in
            if !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
                try? await Task.sleep(nanoseconds: 170_000_000)
            }
            guard let self, self.hideGeneration == generation, !self.isVisible else { return }
            views.forEach { $0.isHidden = true }
        }
    }
}
