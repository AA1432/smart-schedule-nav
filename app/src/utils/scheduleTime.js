export function toScheduleTimestamp(dateStr, startTimeStr = "00:00") {
  const safeTime = startTimeStr && startTimeStr.trim() ? startTimeStr.trim() : "00:00";
  return new Date(`${dateStr}T${safeTime}:00`).getTime();
}

export function findPreviousPlace(schedules, targetSchedule) {
  const targetTs = toScheduleTimestamp(targetSchedule.date, targetSchedule.startTime);
  if (Number.isNaN(targetTs)) return null;

  const candidates = schedules
    .filter((item) => item.id !== targetSchedule.id && item.destination?.name)
    .map((item) => ({
      ...item,
      ts: toScheduleTimestamp(item.date, item.startTime),
    }))
    .filter((item) => !Number.isNaN(item.ts) && item.ts < targetTs)
    .sort((a, b) => b.ts - a.ts);

  return candidates.length > 0 ? candidates[0].destination : null;
}