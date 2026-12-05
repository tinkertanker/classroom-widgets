import SwiftUI
import UIKit

private enum TimerSetupTab: String, CaseIterable, Identifiable {
    case duration
    case endAt

    var id: String { rawValue }
    var title: String { self == .duration ? "Duration" : "End at" }
}

private enum TimerSetupInput: Hashable {
    case durationHours
    case durationMinutes
    case durationSeconds
    case endHour
    case endMinute
}

struct TimerSetupSheet: View {
    @Environment(\.dismiss) private var dismiss

    let allowsEndAt: Bool
    let onApplyDuration: (TimeInterval) -> Void
    let onApplyEndAt: (ClockTimeSelection) -> Void

    @State private var tab: TimerSetupTab = .duration
    @State private var hoursText: String
    @State private var minutesText: String
    @State private var secondsText: String
    @State private var endHourText: String
    @State private var endMinuteText: String
    @State private var endPeriod: ClockPeriod
    @State private var focusedInput: TimerSetupInput?
    @State private var previewUpdatedAt = Date()
    @State private var confirmsEndTimeRollover = false

    init(
        initialDuration: TimeInterval,
        allowsEndAt: Bool,
        onApplyDuration: @escaping (TimeInterval) -> Void,
        onApplyEndAt: @escaping (ClockTimeSelection) -> Void
    ) {
        self.allowsEndAt = allowsEndAt
        self.onApplyDuration = onApplyDuration
        self.onApplyEndAt = onApplyEndAt

        let total = min(Int(CountdownTimer.maximumDuration), max(0, Int(ceil(initialDuration))))
        let endSelection = defaultEndTimeSelection()
        _hoursText = State(initialValue: String(format: "%02d", total / 3_600))
        _minutesText = State(initialValue: String(format: "%02d", total % 3_600 / 60))
        _secondsText = State(initialValue: String(format: "%02d", total % 60))
        _endHourText = State(initialValue: String(format: "%02d", endSelection.hour))
        _endMinuteText = State(initialValue: String(format: "%02d", endSelection.minute))
        _endPeriod = State(initialValue: endSelection.period)
    }

    private var selectedDuration: TimeInterval? {
        guard let hours = Int(hoursText), (0...99).contains(hours),
              let minutes = Int(minutesText), (0...59).contains(minutes),
              let seconds = Int(secondsText), (0...59).contains(seconds) else { return nil }
        return TimeInterval(hours * 3_600 + minutes * 60 + seconds)
    }

    private var selectedEndTime: ClockTimeSelection? {
        guard let hour = Int(endHourText), (1...12).contains(hour),
              let minute = Int(endMinuteText), (0...59).contains(minute) else { return nil }
        return ClockTimeSelection(hour: hour, minute: minute, period: endPeriod)
    }

    var body: some View {
        ScrollViewReader { scrollProxy in
            ScrollView {
                VStack(spacing: 18) {
                    sheetHeader

                    if allowsEndAt {
                        Picker("Set timer mode", selection: $tab) {
                            ForEach(TimerSetupTab.allCases) { option in
                                Text(option.title).tag(option)
                            }
                        }
                        .pickerStyle(.segmented)
                        .accessibilityIdentifier("timer-setup-mode")
                    }

                    if tab == .duration {
                        durationEntry
                    } else {
                        endAtEntry
                    }
                }
                .padding(.horizontal, 22)
                .padding(.top, 26)
                .padding(.bottom, 18)
            }
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                applyButton
            }
            .presentationDetents(focusedInput == nil ? [.height(450), .large] : [.large])
            .presentationDragIndicator(.visible)
            .onChange(of: focusedInput) { _, input in
                guard let input else { return }
                withAnimation(.easeInOut(duration: 0.2)) {
                    scrollProxy.scrollTo(input, anchor: .center)
                }
            }
            .onChange(of: selectedEndTime) { _, _ in
                previewUpdatedAt = Date()
            }
            .task(id: tab) {
                guard tab == .endAt else { return }
                while !Task.isCancelled {
                    previewUpdatedAt = Date()
                    do {
                        try await Task.sleep(nanoseconds: 1_000_000_000)
                    } catch {
                        return
                    }
                }
            }
            .alert("End time has passed", isPresented: $confirmsEndTimeRollover) {
                Button("Use next occurrence") {
                    guard let selectedEndTime else { return }
                    onApplyEndAt(selectedEndTime)
                    dismiss()
                }
                Button("Keep editing", role: .cancel) {}
            } message: {
                Text("The selected clock time passed while the preview was showing. Set a countdown to its next occurrence instead?")
            }
        }
    }

    private var sheetHeader: some View {
        HStack {
            Text(allowsEndAt ? "Set timer" : "Edit remaining")
                .font(.system(size: 21, weight: .semibold, design: .rounded))
            Spacer()
            Button {
                focusedInput = nil
                dismiss()
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(.secondary)
                    .frame(width: 34, height: 34)
                    .background(.quaternary, in: Circle())
            }
            .accessibilityLabel("Cancel")
            .accessibilityIdentifier("cancel-timer-setup")
        }
    }

    private var durationEntry: some View {
        VStack(spacing: 14) {
            HStack(spacing: 7) {
                numericField(title: "Hours", input: .durationHours, text: $hoursText, identifier: "duration-hours")
                separator
                numericField(title: "Minutes", input: .durationMinutes, text: $minutesText, identifier: "duration-minutes")
                separator
                numericField(title: "Seconds", input: .durationSeconds, text: $secondsText, identifier: "duration-seconds")
            }
            Text("Tap a number to type. Up to 99 hours, 59 minutes, and 59 seconds.")
                .font(.system(size: 12, weight: .regular, design: .rounded))
                .foregroundStyle(TimerColors.secondaryText)
                .multilineTextAlignment(.center)
            if let durationInputError {
                Text(durationInputError)
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(Color(hex: 0xB85D5D))
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("duration-input-error")
            }
        }
    }

    private var endAtEntry: some View {
        VStack(spacing: 14) {
            HStack(spacing: 7) {
                numericField(title: "Hour", input: .endHour, text: $endHourText, identifier: "end-time-hour")
                separator
                numericField(title: "Minute", input: .endMinute, text: $endMinuteText, identifier: "end-time-minute")
                periodButton
            }

            endAtPreview
                .font(.system(size: 13, weight: .medium, design: .rounded))
                .foregroundStyle(TimerColors.secondaryText)
                .multilineTextAlignment(.center)
                .accessibilityIdentifier("end-time-preview")
            if selectedEndTime == nil {
                Text("Use an hour from 1 to 12 and minutes from 00 to 59.")
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(Color(hex: 0xB85D5D))
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier("end-time-input-error")
            }
        }
    }

    private func numericField(
        title: String,
        input: TimerSetupInput,
        text: Binding<String>,
        identifier: String
    ) -> some View {
        VStack(spacing: 6) {
            Text(title)
                .font(.system(size: 11, weight: .medium, design: .rounded))
                .foregroundStyle(TimerColors.secondaryText)

            TimerDigitField(
                text: text,
                focusedInput: $focusedInput,
                input: input,
                accessibilityLabel: title,
                identifier: identifier
            )
            .frame(height: 48)
            .frame(maxWidth: .infinity)
            .background(Color.primary.opacity(0.045), in: RoundedRectangle(cornerRadius: 12))
            .overlay {
                RoundedRectangle(cornerRadius: 12)
                    .stroke(focusedInput == input ? TimerColors.sage : Color.primary.opacity(0.1), lineWidth: focusedInput == input ? 1.5 : 1)
            }
        }
        .frame(maxWidth: .infinity)
        .id(input)
    }

    private var separator: some View {
        Text(":")
            .font(.system(size: 28, weight: .semibold, design: .rounded).monospacedDigit())
            .foregroundStyle(TimerColors.secondaryText)
            .padding(.top, 17)
            .accessibilityHidden(true)
    }

    private var periodButton: some View {
        Button {
            focusedInput = nil
            endPeriod = endPeriod == .am ? .pm : .am
        } label: {
            VStack(spacing: 6) {
                Text("Period")
                    .font(.system(size: 11, weight: .medium, design: .rounded))
                    .foregroundStyle(TimerColors.secondaryText)
                Text(endPeriod.rawValue)
                    .font(.system(size: 20, weight: .semibold, design: .rounded))
                    .foregroundStyle(TimerColors.sage)
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .background(Color.primary.opacity(0.045), in: RoundedRectangle(cornerRadius: 12))
            }
        }
        .buttonStyle(.plain)
        .frame(maxWidth: .infinity)
        .accessibilityLabel("AM or PM, \(endPeriod.rawValue)")
        .accessibilityHint("Tap to switch AM or PM.")
        .accessibilityIdentifier("end-time-period")
    }

    private var endAtPreview: some View {
        guard let selectedEndTime else { return Text("Enter a valid end time.") }
        let target = nextClockTime(selectedEndTime, after: previewUpdatedAt)
        let label = Calendar.current.isDateInToday(target) ? "Today" : "Tomorrow"
        return Text("\(label) · about \(approximateDuration(target.timeIntervalSince(previewUpdatedAt)))")
    }

    private var applyTitle: String {
        tab == .duration ? "Apply duration" : "Set end time"
    }

    private var isApplyDisabled: Bool {
        if tab == .duration {
            guard let selectedDuration else { return true }
            return selectedDuration == 0
        }
        return selectedEndTime == nil
    }

    private var applyButton: some View {
        Button(action: applySelection) {
            Text(applyTitle)
                .font(.system(size: 17, weight: .semibold, design: .rounded))
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity, minHeight: 52)
                .background(isApplyDisabled ? TimerColors.muted : TimerColors.sage, in: RoundedRectangle(cornerRadius: 16))
        }
        .disabled(isApplyDisabled)
        .accessibilityIdentifier(tab == .duration ? "apply-duration-button" : "apply-end-at-button")
        .padding(.horizontal, 22)
        .padding(.top, 12)
        .padding(.bottom, 18)
        .background(.regularMaterial)
        .overlay(alignment: .top) {
            Rectangle()
                .fill(Color.primary.opacity(0.08))
                .frame(height: 0.5)
        }
    }

    private func applySelection() {
        if tab == .duration {
            guard let selectedDuration else { return }
            onApplyDuration(selectedDuration)
            dismiss()
            return
        }

        guard let selectedEndTime else { return }
        let now = Date()
        guard !clockTimeOccurrenceRolledOver(selectedEndTime, from: previewUpdatedAt, to: now) else {
            confirmsEndTimeRollover = true
            return
        }

        onApplyEndAt(selectedEndTime)
        dismiss()
    }

    private var durationInputError: String? {
        guard let hours = Int(hoursText), let minutes = Int(minutesText), let seconds = Int(secondsText) else {
            return "Enter a value in each field."
        }
        guard (0...99).contains(hours) else { return "Hours must be between 00 and 99." }
        guard (0...59).contains(minutes), (0...59).contains(seconds) else {
            return "Minutes and seconds must be between 00 and 59."
        }
        guard hours != 0 || minutes != 0 || seconds != 0 else { return "Enter a duration greater than zero." }
        return nil
    }

    private func approximateDuration(_ interval: TimeInterval) -> String {
        let totalMinutes = max(1, Int(ceil(interval / 60)))
        if totalMinutes < 60 {
            return "\(totalMinutes) min"
        }
        let hours = totalMinutes / 60
        let remainingMinutes = totalMinutes % 60
        return remainingMinutes == 0 ? "\(hours) hr" : "\(hours) hr \(remainingMinutes) min"
    }
}

private struct TimerDigitField: UIViewRepresentable {
    @Binding var text: String
    @Binding var focusedInput: TimerSetupInput?

    let input: TimerSetupInput
    let accessibilityLabel: String
    let identifier: String

    func makeUIView(context: Context) -> UITextField {
        let textField = UITextField()
        textField.keyboardType = .numberPad
        textField.textAlignment = .center
        textField.font = .monospacedDigitSystemFont(ofSize: 30, weight: .semibold)
        textField.textColor = .label
        textField.tintColor = UIColor(TimerColors.sage)
        textField.borderStyle = .none
        textField.autocorrectionType = .no
        textField.spellCheckingType = .no
        textField.adjustsFontSizeToFitWidth = true
        textField.minimumFontSize = 20
        textField.delegate = context.coordinator
        textField.addTarget(context.coordinator, action: #selector(Coordinator.textDidChange(_:)), for: .editingChanged)
        textField.accessibilityLabel = accessibilityLabel
        textField.accessibilityIdentifier = identifier
        textField.text = text
        textField.inputAccessoryView = context.coordinator.toolbar
        context.coordinator.textField = textField
        return textField
    }

    func updateUIView(_ textField: UITextField, context: Context) {
        context.coordinator.parent = self
        if textField.text != text {
            textField.text = text
        }
        if focusedInput == input {
            if !textField.isFirstResponder {
                textField.becomeFirstResponder()
            }
        } else if textField.isFirstResponder {
            textField.resignFirstResponder()
        }
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(parent: self)
    }

    final class Coordinator: NSObject, UITextFieldDelegate {
        var parent: TimerDigitField
        weak var textField: UITextField?
        let toolbar: UIToolbar

        init(parent: TimerDigitField) {
            self.parent = parent
            toolbar = UIToolbar()
            super.init()
            let doneButton = UIBarButtonItem(title: "Done", style: .done, target: self, action: #selector(doneEditing))
            doneButton.accessibilityIdentifier = "timer-input-done"
            toolbar.items = [
                UIBarButtonItem(barButtonSystemItem: .flexibleSpace, target: nil, action: nil),
                doneButton
            ]
            toolbar.sizeToFit()
        }

        @objc func textDidChange(_ textField: UITextField) {
            parent.text = textField.text ?? ""
        }

        func textFieldDidBeginEditing(_ textField: UITextField) {
            parent.focusedInput = parent.input
            if let range = textField.textRange(from: textField.beginningOfDocument, to: textField.endOfDocument) {
                textField.selectedTextRange = range
            }
        }

        func textFieldDidEndEditing(_ textField: UITextField) {
            if parent.focusedInput == parent.input {
                parent.focusedInput = nil
            }
        }

        func textField(_ textField: UITextField, shouldChangeCharactersIn range: NSRange, replacementString string: String) -> Bool {
            guard string.unicodeScalars.allSatisfy({ CharacterSet(charactersIn: "0123456789").contains($0) }) else { return false }
            let current = textField.text ?? ""
            let candidate = (current as NSString).replacingCharacters(in: range, with: string)
            return candidate.count <= 2
        }

        @objc private func doneEditing() {
            textField?.resignFirstResponder()
            if parent.focusedInput == parent.input {
                parent.focusedInput = nil
            }
        }
    }
}

struct TimerSoundSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Binding var muted: Bool
    @Binding var soundMode: String

    var body: some View {
        VStack(spacing: 24) {
            HStack {
                Text("Sound")
                    .font(.system(size: 21, weight: .semibold, design: .rounded))
                Spacer()
                Button("Done") { dismiss() }
                    .font(.system(size: 16, weight: .semibold, design: .rounded))
                    .accessibilityIdentifier("sound-done-button")
            }

            Toggle(isOn: $muted) {
                Label("Mute", systemImage: muted ? "speaker.slash.fill" : "speaker.wave.2.fill")
                    .font(.system(size: 16, weight: .medium, design: .rounded))
            }
            .tint(TimerColors.sage)
            .accessibilityIdentifier("mute-sound-toggle")

            Picker("Timer sound length", selection: $soundMode) {
                Text("Short").tag("short")
                Text("Long").tag("long")
            }
            .pickerStyle(.segmented)
            .disabled(muted)
            .accessibilityIdentifier("sound-mode-picker")

            Text("The selected sound plays when the countdown ends.")
                .font(.system(size: 13, weight: .regular, design: .rounded))
                .foregroundStyle(TimerColors.secondaryText)
                .frame(maxWidth: .infinity, alignment: .leading)

            Spacer(minLength: 0)
        }
        .padding(24)
        .presentationDetents([.height(300), .medium])
        .presentationDragIndicator(.visible)
    }
}

enum TimerColors {
    static let sage = Color(hex: 0x39744C)
    static let muted = Color(hex: 0xA7A39D)
    static let secondaryText = Color(hex: 0x77716A)
}

extension Color {
    init(hex: UInt32) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xff) / 255,
            green: Double((hex >> 8) & 0xff) / 255,
            blue: Double(hex & 0xff) / 255,
            opacity: 1
        )
    }
}
