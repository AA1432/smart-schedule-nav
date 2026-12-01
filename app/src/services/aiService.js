const DEFAULT_AI_CONFIG = {
  parseEndpoint: "", // 예: "/api/parse-schedule" (서버리스 프록시 사용 시 지정)
  searchEndpoint: "", // 예: "/api/search-places"
};

let currentAiConfig = { ...DEFAULT_AI_CONFIG };

export function configureAiService(partialConfig = {}) {
  currentAiConfig = {
    ...currentAiConfig,
    ...partialConfig,
  };
}

function addDaysToDateStr(baseDateStr, deltaDays) {
  const base = new Date(`${baseDateStr}T00:00:00`);
  if (Number.isNaN(base.getTime())) return baseDateStr;
  base.setDate(base.getDate() + deltaDays);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, "0");
  const d = String(base.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function normalizeTo24h(hourRaw, minuteRaw = 0, periodHint = "") {
  let hour = Number(hourRaw);
  const minute = Number(minuteRaw || 0);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return null;
  if (minute < 0 || minute > 59) return null;

  if ((periodHint === "오후" || periodHint === "저녁" || periodHint === "밤") && hour >= 1 && hour <= 11) {
    hour += 12;
  } else if (periodHint === "오전" && hour === 12) {
    hour = 0;
  }

  if (hour < 0 || hour > 23) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function extractTimesFromText(text) {
  // 예: "오후 2시부터 3시 반까지", "14:00~15:30", "오후 3시 30분"
  const rangeMatch = text.match(
    /(오전|오후|저녁|밤)?\s*(\d{1,2})(?::(\d{1,2})|\s*시(?:\s*(\d{1,2})\s*분|\s*반)?)?\s*(?:부터|~|-)\s*(오전|오후|저녁|밤)?\s*(\d{1,2})(?::(\d{1,2})|\s*시(?:\s*(\d{1,2})\s*분|\s*반)?)?/
  );

  if (rangeMatch) {
    const startPeriod = rangeMatch[1] || "";
    const startHour = rangeMatch[2];
    const startMin = rangeMatch[3] || rangeMatch[4] || (text.includes("시 반") ? 30 : 0);

    const endPeriod = rangeMatch[5] || startPeriod;
    const endHour = rangeMatch[6];
    const endMin = rangeMatch[7] || rangeMatch[8] || (rangeMatch[0].includes("반") ? 30 : 0);

    const startTime = normalizeTo24h(startHour, startMin, startPeriod) || "09:00";
    let endTime = normalizeTo24h(endHour, endMin, endPeriod);
    if (endTime && endTime < startTime) {
      endTime = null;
    }
    return { startTime, endTime };
  }

  const singleMatch = text.match(
    /(오전|오후|저녁|밤)?\s*(\d{1,2})(?::(\d{1,2})|\s*시(?:\s*(\d{1,2})\s*분|\s*반)?)/
  );
  if (singleMatch) {
    const period = singleMatch[1] || "";
    const min = singleMatch[3] || singleMatch[4] || (singleMatch[0].includes("반") ? 30 : 0);
    const startTime = normalizeTo24h(singleMatch[2], min, period) || "09:00";
    return { startTime, endTime: null };
  }

  return { startTime: "09:00", endTime: null };
}

function extractDateFromText(text, baseDate) {
  const explicitMatch = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (explicitMatch) {
    const y = explicitMatch[1];
    const m = String(Number(explicitMatch[2])).padStart(2, "0");
    const d = String(Number(explicitMatch[3])).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  if (text.includes("내일")) return addDaysToDateStr(baseDate, 1);
  if (text.includes("모레")) return addDaysToDateStr(baseDate, 2);
  if (text.includes("글피")) return addDaysToDateStr(baseDate, 3);
  return baseDate;
}

function extractDestinationName(text) {
  // 명시적 장소 표현(예: "춘천역에서", "한림대병원 가기", "춘천시청 미팅")을 보수적으로 추출
  const atMatch = text.match(/([가-힣A-Za-z0-9\s]{2,20}?)(?:에서|으로|로)\s*(?:모임|미팅|회의|진료|식사|점심|저녁|약속|방문|출발|도착|가기|이동)/);
  if (atMatch && atMatch[1]) {
    const cleaned = atMatch[1].replace(/^(오늘|내일|모레|글피|오전|오후|저녁|밤)\s*/g, "").trim();
    if (cleaned && !/^\d/.test(cleaned)) {
      return cleaned;
    }
  }
  return null;
}

function sanitizeParsedSchedule(raw, fallbackText, baseDate) {
  const startTime =
    typeof raw?.startTime === "string" && /^\d{2}:\d{2}$/.test(raw.startTime)
      ? raw.startTime
      : "09:00";

  let endTime =
    typeof raw?.endTime === "string" && /^\d{2}:\d{2}$/.test(raw.endTime)
      ? raw.endTime
      : null;

  if (endTime && endTime < startTime) {
    endTime = null;
  }

  return {
    title: typeof raw?.title === "string" && raw.title.trim() ? raw.title.trim() : fallbackText.trim(),
    date: typeof raw?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : baseDate,
    startTime,
    endTime,
    originName:
      typeof raw?.originName === "string" && raw.originName.trim() ? raw.originName.trim() : null,
    destinationName:
      typeof raw?.destinationName === "string" && raw.destinationName.trim()
        ? raw.destinationName.trim()
        : null,
  };
}

/**
 * 자연어 일정 문장을 구조화된 일정 초안으로 변환합니다.
 * @param {string} naturalText
 * @param {string} baseDate - YYYY-MM-DD
 */
export async function parseScheduleFromText(naturalText, baseDate) {
  const text = (naturalText || "").trim();
  if (!text) {
    throw new Error("일정으로 변환할 텍스트를 입력해 주세요.");
  }

  if (currentAiConfig.parseEndpoint) {
    const res = await fetch(currentAiConfig.parseEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, baseDate, timezone: "Asia/Seoul" }),
    });
    if (!res.ok) {
      throw new Error(`일정 파싱 API 오류 (${res.status})`);
    }
    const data = await res.json();
    return sanitizeParsedSchedule(data, text, baseDate);
  }

  // 로컬 규칙 기반 fallback 파서
  const date = extractDateFromText(text, baseDate);
  const { startTime, endTime } = extractTimesFromText(text);
  const destinationName = extractDestinationName(text);

  return sanitizeParsedSchedule(
    {
      title: text,
      date,
      startTime,
      endTime,
      originName: null,
      destinationName,
    },
    text,
    baseDate
  );
}

/**
 * 자연어 조건으로 장소 후보 목록을 검색합니다.
 * 반환된 후보는 UI에서 사용자가 "일정에 등록"을 누를 때만 일정에 반영됩니다.
 * @param {string} query
 * @param {{ lat?: number, lng?: number }} [nearCoords]
 */
export async function searchPlacesWithAI(query, nearCoords = null) {
  const q = (query || "").trim();
  if (!q) {
    throw new Error("검색할 장소 조건을 입력해 주세요.");
  }

  if (currentAiConfig.searchEndpoint) {
    const res = await fetch(currentAiConfig.searchEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: q, nearCoords }),
    });
    if (!res.ok) {
      throw new Error(`장소 검색 API 오류 (${res.status})`);
    }
    const data = await res.json();
    return Array.isArray(data.places) ? data.places : [];
  }

  // 로컬 추천 후보 fallback (실제 지도/LLM 엔드포인트 연결 시 교체 가능)
  const baseLat = nearCoords?.lat ?? 37.8813;
  const baseLng = nearCoords?.lng ?? 127.7298;

  return [
    {
      name: `${q} 추천 장소 A`,
      address: "강원특별자치도 춘천시 중앙로 일대",
      lat: baseLat,
      lng: baseLng,
      reason: `"${q}" 조건에 부합하는 추천 후보`,
    },
    {
      name: `${q} 추천 장소 B`,
      address: "강원특별자치도 춘천시 퇴계로 일대",
      lat: Number((baseLat - 0.008).toFixed(6)),
      lng: Number((baseLng + 0.009).toFixed(6)),
      reason: "이동 동선 및 접근성 양호",
    },
  ];
}
