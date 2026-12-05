import XCTest

final class ClassroomWidgetsUITests: XCTestCase {
    func testFocusHidesControlsAndTapRevealsThemWithoutPausing() {
        let app = XCUIApplication()
        app.launchArguments = ["--ui-testing"]
        app.launch()

        let startButton = app.buttons["start-button"]
        XCTAssertTrue(startButton.waitForExistence(timeout: 5))
        startButton.tap()

        let dial = timerDial(in: app)
        XCTAssertTrue(dial.waitForExistence(timeout: 3))
        let dialFrame = dial.frame

        let focusCountdown = focusCountdownControl(in: app)
        XCTAssertTrue(focusCountdown.waitForExistence(timeout: 7))
        XCTAssertFalse(app.buttons["pause-button"].exists)
        assertVisibleFaceUnchanged(timerDial(in: app).frame, matches: dialFrame)

        let countdownBeforeReveal = focusCountdown.label
        XCTAssertTrue(countdownBeforeReveal.hasPrefix("Running, "))
        let focusedTime = String(countdownBeforeReveal.dropFirst("Running, ".count))
        XCTAssertTrue(focusedTime.range(of: "^\\d{2}:\\d{2}(?::\\d{2})?$", options: .regularExpression) != nil)
        XCTAssertNotEqual(focusedTime, "01:00")
        focusCountdown.tap()

        let pauseButton = app.buttons["pause-button"]
        XCTAssertTrue(pauseButton.waitForExistence(timeout: 2))
        assertVisibleFaceUnchanged(timerDial(in: app).frame, matches: dialFrame)
        let countdownAfterReveal = app.staticTexts["timer-countdown"].label
        XCTAssertNotEqual(countdownAfterReveal, "01:00")
        XCTAssertFalse(focusCountdownControl(in: app).exists)

        sleep(2)
        XCTAssertNotEqual(app.staticTexts["timer-countdown"].label, countdownAfterReveal)

        pauseButton.tap()
        let pausedTime = app.staticTexts["timer-countdown"].label
        sleep(2)
        XCTAssertEqual(app.staticTexts["timer-countdown"].label, pausedTime)
    }

    func testSoundSheetKeepsControlsVisibleAndResetsFocusIdleTimer() {
        let app = XCUIApplication()
        app.launchArguments = ["--ui-testing"]
        app.launch()

        app.buttons["start-button"].tap()
        app.buttons["sound-settings-button"].tap()
        let doneButton = app.buttons["sound-done-button"]
        XCTAssertTrue(doneButton.waitForExistence(timeout: 3))

        sleep(6)
        doneButton.tap()

        let pauseButton = app.buttons["pause-button"]
        XCTAssertTrue(pauseButton.waitForExistence(timeout: 2))
        sleep(2)
        XCTAssertTrue(pauseButton.exists)
    }

    func testControlsReturnWhenCountdownFinishes() {
        let app = XCUIApplication()
        app.launchArguments = ["--ui-testing"]
        app.launch()

        let setTimeButton = app.buttons["set-time-button"]
        XCTAssertTrue(setTimeButton.waitForExistence(timeout: 5))
        setTimeButton.tap()

        let hoursField = app.textFields["duration-hours"]
        let minutesField = app.textFields["duration-minutes"]
        let secondsField = app.textFields["duration-seconds"]
        XCTAssertTrue(secondsField.waitForExistence(timeout: 3))
        let applyButton = app.buttons["apply-duration-button"]

        hoursField.tap()
        hoursField.typeText("99")
        minutesField.tap()
        minutesField.typeText("59")
        secondsField.tap()
        secondsField.typeText("59")
        XCTAssertTrue(applyButton.isEnabled)

        minutesField.tap()
        minutesField.typeText("60")
        XCTAssertFalse(applyButton.isEnabled)

        hoursField.tap()
        hoursField.typeText("00")
        minutesField.tap()
        minutesField.typeText("00")
        secondsField.tap()
        secondsField.typeText("05")

        XCTAssertTrue(applyButton.isHittable)
        applyButton.tap()
        app.buttons["start-button"].tap()

        XCTAssertTrue(app.staticTexts["timer-finished"].waitForExistence(timeout: 8))
        XCTAssertTrue(app.buttons["restart-button"].exists)
    }

    func testEndAtAcceptsTypedTimeAndValidatesRanges() {
        let app = XCUIApplication()
        app.launchArguments = ["--ui-testing"]
        app.launch()

        app.buttons["set-time-button"].tap()
        let endAtTab = app.segmentedControls["timer-setup-mode"].buttons["End at"]
        XCTAssertTrue(endAtTab.waitForExistence(timeout: 3))
        endAtTab.tap()

        let hourField = app.textFields["end-time-hour"]
        let minuteField = app.textFields["end-time-minute"]
        XCTAssertTrue(hourField.waitForExistence(timeout: 3))
        hourField.tap()
        hourField.typeText("13")
        XCTAssertFalse(app.buttons["apply-end-at-button"].isEnabled)

        hourField.tap()
        hourField.typeText("09")
        minuteField.tap()
        minuteField.typeText("60")
        XCTAssertFalse(app.buttons["apply-end-at-button"].isEnabled)

        minuteField.tap()
        minuteField.typeText("37")
        let periodButton = app.buttons["end-time-period"]
        let initialPeriod = periodButton.label
        periodButton.tap()
        XCTAssertNotEqual(periodButton.label, initialPeriod)
        XCTAssertTrue(app.buttons["apply-end-at-button"].isHittable)
    }

    private func focusCountdownControl(in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH %@", "Running, "))
            .firstMatch
    }

    private func assertVisibleFaceUnchanged(_ frame: CGRect, matches expected: CGRect, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(frame.width, expected.width, accuracy: 1, file: file, line: line)
        XCTAssertEqual(frame.height, expected.height, accuracy: 1, file: file, line: line)
        XCTAssertEqual(frame.minX, expected.minX, accuracy: 1, file: file, line: line)
        XCTAssertEqual(frame.minY, expected.minY, accuracy: 1, file: file, line: line)
    }

    private func timerDial(in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any)
            .matching(identifier: "timer-dial")
            .firstMatch
    }
}
