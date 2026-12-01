import { toScheduleTimestamp } from "./utils/scheduleTime.js";
import { canLaunchNavigation, launchNavigation } from "./services/navLauncher.js";
import {
  pickLocalSaveTarget,
  loadFromPickedLocalFile,
  saveToBoundLocalFile,
  clearBoundLocalFile,
} from "./services/localFileIsolated.js";

// aiService.js가 존재하면 동적으로 불러오고, 없으면 로컬 규칙 기반 fallback 사용
let aiModule = null;
try {
  aiModule = await import("./services/aiService.js");
} catch {
  aiModule = null;
}

const state = {
  schedules: [],
  boundFileName: null,
  placeCandidates: [],
};

const els = {
  boundFileName: document.getElementById("boundFileName"),
  pickSaveBtn: document.getElementById("pickSaveBtn"),
  loadFileBtn: document.getElementById("loadFileBtn"),
  clearFileBtn: document.getElementById("clearFileBtn"),
  statusBanner: document.getElementById("statusBanner"),

  manualForm: document.getElementById("manualScheduleForm"),
  titleInput: document.getElementById("titleInput"),
  dateInput: document.getElementById("dateInput"),
  startTimeInput: document.getElementById("startTimeInput"),
  endTimeInput: document.getElementById("endTimeInput"),
  destNameInput: document.getElementById("destNameInput"),
  destAddressInput: document.getElementById("destAddressInput"),
  originNameInput: document.getElementById("originNameInput"),

  aiTextForm: document.getElementById("aiTextForm"),
  aiTextInput: document.getElementById("aiTextInput"),

  aiPlaceSearchForm: document.getElementById("aiPlaceSearchForm"),
  placeQueryInput: document.getElementById("placeQueryInput"),
  placeCandidates: document.getElementById("placeCandidates"),

  scheduleList: document.getElementById("scheduleList"),
};

function getTodayDateStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function showBanner(message, type = "info") {
  els.statusBanner.textContent = message;
  els.statusBanner.className = `banner show ${type}`;
}

function buildPlace(name, address = "", lat = null, lng = null) {
  const trimmedName = (name || "").trim();
  const trimmedAddr = (address || "").trim();
  if (!trimmedName && !trimmedAddr && lat == null && lng == null) {
    return null;
  }
  return {
    name: trimmedName || trimmedAddr || "지정 장소",
    address: trimmedAddr,
    lat,
    lng,
  };
}

function getSortedSchedules() {
  return [...state.schedules].sort((a, b) => {
    const ta = toScheduleTimestamp(a.date, a.startTime);
    const tb = toScheduleTimestamp(b.date, b.startTime);
    if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
    if (Number.isNaN(ta)) return 1;
    if (Number.isNaN(tb)) return -1;
    return ta - tb;
  });
}

async function persistSchedules(feedbackPrefix = "저장 완료") {
  try {
    const res = await saveToBoundLocalFile(state.schedules);
    state.boundFileName = res.fileName;
    renderFileStatus();
    showBanner(`${feedbackPrefix} — 파일(${res.fileName})에 반영되었습니다.`, "info");
  } catch (err) {
    if (err?.name === "AbortError") {
      showBanner("파일 저장 위치 선택이 취소되었습니다.", "warn");
      return;
    }
    showBanner(`저장 오류: ${err.message}`, "warn");
  }
}

function renderFileStatus() {
  els.boundFileName.textContent = state.boundFileName
    ? state.boundFileName
    : "연결 안 됨 (저장 시 선택 또는 다운로드)";
}

function renderPlaceCandidates() {
  if (state.placeCandidates.length === 0) {
    els.placeCandidates.innerHTML = "";
    return;
  }

  els.placeCandidates.innerHTML = state.placeCandidates
    .map(
      (place, idx) => `
      <div class="candidate-item">
        <div>
          <div><strong>${escapeHtml(place.name)}</strong></div>
          <div class="candidate-meta">${escapeHtml(place.address || "주소 정보 없음")}${
        place.reason ? ` · ${escapeHtml(place.reason)}` : ""
      }</div>
        </div>
        <button type="button" class="primary" data-register-idx="${idx}">일정에 등록</button>
      </div>
    `
    )
    .join("");
}

function renderSchedules() {
  const sorted = getSortedSchedules();
  if (sorted.length === 0) {
    els.scheduleList.innerHTML = `<p class="candidate-meta">등록된 일정이 없습니다. 왼쪽에서 일정을 추가해 보세요.</p>`;
    return;
  }

  els.scheduleList.innerHTML = sorted
    .map((sch) => {
      const timeLabel = sch.endTime ? `${sch.startTime} ~ ${sch.endTime}` : sch.startTime;
      const destText = sch.destination
        ? `${sch.destination.name}${sch.destination.address ? ` (${sch.destination.address})` : ""}`
        : "장소 미지정(선택 안 함)";
      const originText = sch.originPlace
        ? sch.originPlace.name
        : "자동 결정(저장값 없음 → 직전 일정/현재 위치)";
      const navEnabled = canLaunchNavigation(sch);

      return `
        <article class="schedule-card" data-id="${escapeHtml(sch.id)}">
          <div class="schedule-top">
            <div>
              <div class="schedule-time">${escapeHtml(sch.date)} · ${escapeHtml(timeLabel)}</div>
              <h3 class="schedule-title">${escapeHtml(sch.title)}</h3>
            </div>
            <button type="button" class="danger" data-action="delete" data-id="${escapeHtml(sch.id)}">삭제</button>
          </div>
          <div class="schedule-places">
            <div><strong>출발지:</strong> ${escapeHtml(originText)}</div>
            <div><strong>도착지:</strong> ${escapeHtml(destText)}</div>
          </div>
          <div class="schedule-actions">
            <button
              type="button"
              class="primary"
              data-action="nav"
              data-id="${escapeHtml(sch.id)}"
              ${navEnabled ? "" : "disabled"}
            >
              ${navEnabled ? "내비 연결" : "내비 불가(도착지 없음)"}
            </button>
          </div>
        </article>
      `;
    })
    .join("");
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// --- AI 파싱 및 검색 (aiService.js 연동 + 로컬 fallback) ---
async function parseTextFallback(text, baseDate) {
  const timeMatch = text.match(/(\d{1,2})(?::(\d{2}))?\s*(?:시)/);
  let startTime = "09:00";
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const min = timeMatch[2] ? Number(timeMatch[2]) : 0;
    if ((text.includes("오후") || text.includes("저녁") || text.includes("밤")) && hour < 12) {
      hour += 12;
    }
    startTime = `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  }

  let date = baseDate;
  if (text.includes("내일")) {
    const d = new Date(`${baseDate}T00:00:00`);
    d.setDate(d.getDate() + 1);
    date = d.toISOString().slice(0, 10);
  } else if (text.includes("모레")) {
    const d = new Date(`${baseDate}T00:00:00`);
    d.setDate(d.getDate() + 2);
    date = d.toISOString().slice(0, 10);
  }

  return {
    title: text.trim(),
    date,
    startTime,
    endTime: null,
    originName: null,
    destinationName: null,
  };
}

async function searchPlacesFallback(query) {
  const q = query.trim();
  return [
    {
      name: `${q} 추천 스팟 1`,
      address: "강원특별자치도 춘천시 중앙로 일대",
      lat: 37.8813,
      lng: 127.7298,
      reason: "접근성 양호",
    },
    {
      name: `${q} 추천 스팟 2`,
      address: "강원특별자치도 춘천시 퇴계로 일대",
      lat: 37.8685,
      lng: 127.7421,
      reason: "주차 및 이동 편리",
    },
  ];
}

// --- 이벤트 핸들러 ---
els.pickSaveBtn.addEventListener("click", async () => {
  try {
    const res = await pickLocalSaveTarget();
    if (res.supported) {
      state.boundFileName = res.fileName;
      renderFileStatus();
      await persistSchedules("저장 위치 연결 완료");
    } else {
      showBanner("이 브라우저는 파일 핸들 직접 지정을 지원하지 않아 다운로드 방식으로 동작합니다.", "warn");
    }
  } catch (err) {
    if (err?.name !== "AbortError") {
      showBanner(`저장 위치 선택 실패: ${err.message}`, "warn");
    }
  }
});

els.loadFileBtn.addEventListener("click", async () => {
  try {
    const loaded = await loadFromPickedLocalFile();
    state.schedules = loaded.schedules;
    state.boundFileName = loaded.fileName;
    renderFileStatus();
    renderSchedules();
    showBanner(`파일(${loaded.fileName})에서 일정 ${state.schedules.length}개를 불러왔습니다.`, "info");
  } catch (err) {
    if (err?.name !== "AbortError") {
      showBanner(`불러오기 실패: ${err.message}`, "warn");
    }
  }
});

els.clearFileBtn.addEventListener("click", () => {
  clearBoundLocalFile();
  state.boundFileName = null;
  renderFileStatus();
  showBanner("로컬 파일 연결이 해제되었습니다.", "info");
});

els.manualForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = els.titleInput.value.trim();
  const date = els.dateInput.value;
  const startTime = els.startTimeInput.value;
  const endTime = els.endTimeInput.value || null;

  if (!title || !date || !startTime) return;
  if (endTime && endTime < startTime) {
    showBanner("종료 시각은 시작 시각보다 빠를 수 없습니다.", "warn");
    return;
  }

  const newSchedule = {
    id: `sch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    date,
    startTime,
    endTime,
    destination: buildPlace(els.destNameInput.value, els.destAddressInput.value),
    originPlace: buildPlace(els.originNameInput.value),
  };

  state.schedules.push(newSchedule);
  renderSchedules();
  els.manualForm.reset();
  els.dateInput.value = date;
  els.startTimeInput.value = "09:00";

  await persistSchedules("새 일정 저장");
});

els.aiTextForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const rawText = els.aiTextInput.value.trim();
  if (!rawText) return;

  const baseDate = els.dateInput.value || getTodayDateStr();
  try {
    const parsed = aiModule?.parseScheduleFromText
      ? await aiModule.parseScheduleFromText(rawText, baseDate)
      : await parseTextFallback(rawText, baseDate);

    const startTime = parsed.startTime || "09:00";
    const endTime =
      parsed.endTime && parsed.endTime >= startTime ? parsed.endTime : null;

    const newSchedule = {
      id: `sch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: parsed.title || rawText,
      date: parsed.date || baseDate,
      startTime,
      endTime,
      destination: parsed.destinationName ? buildPlace(parsed.destinationName) : null,
      originPlace: parsed.originName ? buildPlace(parsed.originName) : null,
    };

    state.schedules.push(newSchedule);
    renderSchedules();
    els.aiTextInput.value = "";
    await persistSchedules("AI 일정 저장");
  } catch (err) {
    showBanner(`AI 일정 파싱 실패: ${err.message}`, "warn");
  }
});

els.aiPlaceSearchForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const query = els.placeQueryInput.value.trim();
  if (!query) return;

  try {
    // 검색만 수행하며, 사용자가 [일정에 등록]을 누르기 전에는 일정 목록을 변경하지 않음
    state.placeCandidates = aiModule?.searchPlacesWithAI
      ? await aiModule.searchPlacesWithAI(query)
      : await searchPlacesFallback(query);
    renderPlaceCandidates();
    showBanner(`"${query}" 장소 후보 ${state.placeCandidates.length}개를 찾았습니다.`, "info");
  } catch (err) {
    showBanner(`장소 검색 실패: ${err.message}`, "warn");
  }
});

els.placeCandidates.addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-register-idx]");
  if (!btn) return;

  const idx = Number(btn.dataset.registerIdx);
  const place = state.placeCandidates[idx];
  if (!place) return;

  const targetDate = els.dateInput.value || getTodayDateStr();
  const targetStart = els.startTimeInput.value || "12:00";

  const registeredSchedule = {
    id: `sch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: `${place.name} 방문`,
    date: targetDate,
    startTime: targetStart,
    endTime: null,
    destination: buildPlace(place.name, place.address, place.lat, place.lng),
    originPlace: null,
  };

  state.schedules.push(registeredSchedule);
  renderSchedules();
  await persistSchedules(`"${place.name}" 일정 등록`);
});

els.scheduleList.addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;

  const { action, id } = btn.dataset;
  const target = state.schedules.find((s) => s.id === id);
  if (!target) return;

  if (action === "delete") {
    state.schedules = state.schedules.filter((s) => s.id !== id);
    renderSchedules();
    await persistSchedules("일정 삭제");
    return;
  }

  if (action === "nav") {
    try {
      const result = await launchNavigation(state.schedules, target);
      const sourceLabelMap = {
        SAVED_ORIGIN: "저장된 출발지",
        PREVIOUS_SCHEDULE: "직전 일정 장소",
        CURRENT_LOCATION: "현재 위치(GPS)",
      };
      const originLabel = sourceLabelMap[result.source] || result.source;
      showBanner(
        `내비 연결 완료 — 출발지: ${result.origin.name} (${originLabel}) → 도착지: ${result.destination.name}`,
        "info"
      );
    } catch (err) {
      showBanner(err.message, "warn");
    }
  }
});

// 초기 기본값 세팅
els.dateInput.value = getTodayDateStr();
renderFileStatus();
renderSchedules();