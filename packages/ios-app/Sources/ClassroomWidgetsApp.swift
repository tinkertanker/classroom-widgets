import SwiftUI
import UIKit
import UserNotifications

@main
struct ClassroomWidgetsApp: App {
    @UIApplicationDelegateAdaptor(TimerNotificationDelegate.self) private var appDelegate

    var body: some Scene {
        WindowGroup {
            ClassroomWidgetView(widget: ClassroomWidget.allCases[0])
        }
    }
}

/// The widgets this app offers, in launcher order. Timer is the first and,
/// for now, the only one, so the app opens straight into it. A launcher
/// comes with the second widget.
enum ClassroomWidget: CaseIterable {
    case timer
}

struct ClassroomWidgetView: View {
    let widget: ClassroomWidget

    var body: some View {
        switch widget {
        case .timer:
            TimerScreen()
        }
    }
}

final class TimerNotificationDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([])
    }
}
