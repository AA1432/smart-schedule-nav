/**
 * @typedef {Object} PlaceInfo
 * @property {string} name - 장소명
 * @property {string} address - 도로명/지번 주소
 * @property {number} lat - 위도
 * @property {number} lng - 경도
 */

/**
 * @typedef {PlaceInfo & { reason: string }} PlaceCandidate
 */

/**
 * @typedef {Object} ParsedSchedule
 * @property {string} title - 일정 제목
 * @property {string} date - YYYY-MM-DD 형식 날짜
 * @property {string | null} startTime - HH:mm 형식 시작 시간
 * @property {string | null} endTime - HH:mm 형식 종료 시간
 * @property {PlaceInfo | null} origin - 출발지 좌표 매핑 정보
 * @property {PlaceInfo | null} destination - 도착지 좌표 매핑 정보
 */

const AI_PROXY_BASE_URL = import.meta.env.VITE_AI_PROXY_URL || '/api/ai';

/**
 * HH:mm 문자열을 분(minute) 단위 정수로 변환합니다.
 * 유효하지 않은 형식이면 null을 반환합니다.
 * @param {string | null | undefined} timeStr
 * @returns {number | null}
 */
function timeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const match = timeStr.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * 장소명을 좌표 및 주소가 포함된 PlaceInfo 객체로 매핑합니다.
 * AI 프록시의 장소 지오코딩 엔드포인트 또는 검색 결과를 활용합니다.
 * @param {string | null | undefined} placeName
 * @returns {Promise<PlaceInfo | null>}
 */
async function resolvePlaceByName(placeName) {
  if (!placeName || !placeName.trim()) return null;

  try {
    const candidates = await searchPlacesWithAI(placeName.trim());
    if (!candidates || candidates.length === 0) return null;

    const bestMatch = candidates[0];
    return {
      name: bestMatch.name,
      address: bestMatch.address,
      lat: bestMatch.lat,
      lng: bestMatch.lng,
    };
  } catch (error) {
    console.warn(`[aiService] 장소 매핑 실패 (${placeName}):`, error);
    return null;
  }
}

/**
 * 자연어 텍스트와 기준 날짜를 받아 구조화된 일정 데이터를 파싱합니다.
 * - endTime이 startTime보다 빠르면 null로 보정합니다.
 * - originName / destinationName이 있을 경우 { name, address, lat, lng } 객체로 매핑합니다.
 *
 * @param {string} naturalText - 예: "내일 오후 2시에 강남역에서 판교역으로 이동해서 팀 미팅"
 * @param {string} [baseDate] - 기준 날짜 (YYYY-MM-DD). 미지정 시 오늘 날짜 사용
 * @returns {Promise<ParsedSchedule>}
 */
export async function parseScheduleFromText(naturalText, baseDate) {
  if (!naturalText || !naturalText.trim()) {
    throw new Error('파싱할 자연어 텍스트를 입력해 주세요.');
  }

  const targetBaseDate = baseDate || new Date().toISOString().slice(0, 10);

  const response = await fetch(`${AI_PROXY_BASE_URL}/parse-schedule`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: naturalText.trim(),
      baseDate: targetBaseDate,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`일정 파싱 요청 실패 (${response.status}): ${errText}`);
  }

  /**
   * AI 프록시 응답 예상 구조:
   * { title, date, startTime, endTime, originName, destinationName }
   */
  const raw = await response.json();

  const startTime = timeToMinutes(raw.startTime) !== null ? raw.startTime.trim() : null;
  let endTime = timeToMinutes(raw.endTime) !== null ? raw.endTime.trim() : null;

  // 핵심 규칙 1: endTime이 startTime보다 빠르면 null로 정리
  if (startTime && endTime) {
    const startMin = timeToMinutes(startTime);
    const endMin = timeToMinutes(endTime);
    if (endMin < startMin) {
      endTime = null;
    }
  }

  // 핵심 규칙 2: originName / destinationName이 있으면 장소 정보로 병렬 매핑, 없으면 null
  const [origin, destination] = await Promise.all([
    raw.originName ? resolvePlaceByName(raw.originName) : Promise.resolve(null),
    raw.destinationName ? resolvePlaceByName(raw.destinationName) : Promise.resolve(null),
  ]);

  return {
    title: raw.title?.trim() || '새 일정',
    date: raw.date || targetBaseDate,
    startTime,
    endTime,
    origin,
    destination,
  };
}

/**
 * 자연어 검색어와 참고 위치(nearPlace)를 기반으로 장소 후보 목록을 추천받습니다.
 * 선택적 등록 원칙: 이 함수는 순수하게 후보 목록만 반환하며, 전역/로컬 schedules 상태를 변경하지 않습니다.
 *
 * @param {string} query - 예: "조용하고 콘센트 많은 작업하기 좋은 카페"
 * @param {PlaceInfo | { lat: number, lng: number, name?: string } | null} [nearPlace=null] - 기준 주변 위치
 * @returns {Promise<PlaceCandidate[]>}
 */
export async function searchPlacesWithAI(query, nearPlace = null) {
  if (!query || !query.trim()) {
    return [];
  }

  const response = await fetch(`${AI_PROXY_BASE_URL}/search-places`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: query.trim(),
      nearPlace: nearPlace
        ? {
            name: nearPlace.name ?? '',
            lat: nearPlace.lat,
            lng: nearPlace.lng,
          }
        : null,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`AI 장소 검색 실패 (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const candidates = Array.isArray(data?.places) ? data.places : Array.isArray(data) ? data : [];

  return candidates
    .filter((item) => item && item.name && typeof item.lat === 'number' && typeof item.lng === 'number')
    .map((item) => ({
      name: String(item.name),
      address: String(item.address || ''),
      lat: Number(item.lat),
      lng: Number(item.lng),
      reason: String(item.reason || ''),
    }));
}

/**
 * [선택적 등록 헬퍼]
 * 사용자가 UI에서 특정 장소 후보의 "일정에 등록" 버튼을 클릭했을 때만 호출하여
 * 기존 일정 폼 상태 또는 새 일정 객체의 출발지/도착지로 반영합니다.
 *
 * @param {PlaceCandidate} candidate - 사용자가 선택한 장소 후보
 * @param {Object} [options]
 * @param {'origin' | 'destination'} [options.targetField='destination'] - 반영할 필드
 * @param {Object | null} [options.draftSchedule=null] - 작성 중인 일정 폼 데이터
 * @param {string} [options.defaultDate] - 새 일정 생성 시 기본 날짜 (YYYY-MM-DD)
 * @returns {Object} schedules 상태에 추가하거나 폼에 세팅할 일정 객체
 */
export function applyPlaceCandidateToSchedule(
  candidate,
  { targetField = 'destination', draftSchedule = null, defaultDate } = {}
) {
  const { reason, ...placeInfo } = candidate;
  const fallbackDate = defaultDate || new Date().toISOString().slice(0, 10);

  // 1. 이미 작성 중인 일정 폼이 있는 경우 해당 필드(origin 또는 destination)만 업데이트
  if (draftSchedule) {
    return {
      ...draftSchedule,
      [targetField]: placeInfo,
    };
  }

  // 2. 작성 중인 폼이 없는 경우 새 일정 객체 생성 (기본값은 destination에 반영)
  return {
    title: `${placeInfo.name} 방문`,
    date: fallbackDate,
    startTime: null,
    endTime: null,
    origin: targetField === 'origin' ? placeInfo : null,
    destination: targetField === 'destination' ? placeInfo : null,
  };
}