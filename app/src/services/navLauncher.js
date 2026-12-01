import { findPreviousPlace } from "../utils/scheduleTime.js";

export function canLaunchNavigation(schedule) {
  const dest = schedule?.destination;
  return Boolean(dest && (dest.name || (dest.lat != null && dest.lng != null)));
}

function getCurrentPositionAsync() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("브라우저가 위치 정보(GPS)를 지원하지 않습니다."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          name: "현재 위치",
          address: "",
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        }),
      () => reject(new Error("현재 위치를 가져올 수 없습니다. 위치 권한을 확인해 주세요.")),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });
}

export async function resolveOriginPlace(schedules, targetSchedule) {
  // 1순위: 일정에 저장된 출발지
  if (targetSchedule.originPlace?.name || targetSchedule.originPlace?.lat != null) {
    return { source: "SAVED_ORIGIN", place: targetSchedule.originPlace };
  }
  // 2순위: 직전 일정의 도착지
  const prevPlace = findPreviousPlace(schedules, targetSchedule);
  if (prevPlace) {
    return { source: "PREVIOUS_SCHEDULE", place: prevPlace };
  }
  // 3순위: 현재 GPS 위치
  const currentPlace = await getCurrentPositionAsync();
  return { source: "CURRENT_LOCATION", place: currentPlace };
}

export async function launchNavigation(schedules, targetSchedule) {
  if (!canLaunchNavigation(targetSchedule)) {
    throw new Error("목적지(장소)가 없는 일정은 내비게이션을 실행할 수 없습니다.");
  }

  const { source, place: origin } = await resolveOriginPlace(schedules, targetSchedule);
  const dest = targetSchedule.destination;

  const originParam =
    origin.lat != null && origin.lng != null
      ? `${encodeURIComponent(origin.name)},${origin.lat},${origin.lng}`
      : encodeURIComponent(origin.name);

  const destParam =
    dest.lat != null && dest.lng != null
      ? `${encodeURIComponent(dest.name)},${dest.lat},${dest.lng}`
      : encodeURIComponent(dest.name);

  const navUrl = `https://map.kakao.com/link/from/${originParam}/to/${destParam}`;
  window.open(navUrl, "_blank", "noopener,noreferrer");

  return { source, origin, destination: dest, navUrl };
}