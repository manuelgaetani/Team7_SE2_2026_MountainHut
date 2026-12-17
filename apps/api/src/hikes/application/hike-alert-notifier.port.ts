// MH-24: emails a stored hike alert to the hut staff. The implementation loads the alert, the hike
// and the recipients itself, so the hikes do not know about emails or templates. It never
// rejects: the alert is already stored, and a failed email is recorded as FAILED.
export abstract class HikeAlertNotifier {
  abstract notify(alertId: number): Promise<void>;
}
