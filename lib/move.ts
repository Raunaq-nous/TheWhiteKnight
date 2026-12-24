import { Application, updateApplication } from "./store";
import { scheduleFollowUp } from "./notifications";

/** Change how far a job has got. Applying also sets a reminder to follow up in seven days. */
export function moveJob(app: Application, status: Application["status"], followUpDays = 7) {
  updateApplication(app.id, { status });
  if (status === "applied") scheduleFollowUp(app.slug, app.company, app.role, followUpDays);
}
