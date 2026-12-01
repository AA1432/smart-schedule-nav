const DEFAULT_FILENAME = "smart-schedule-nav-data.json";
let boundFileHandle = null;

export async function pickLocalSaveTarget() {
  if (!window.showSaveFilePicker) {
    return { supported: false, fileName: DEFAULT_FILENAME };
  }
  boundFileHandle = await window.showSaveFilePicker({
    suggestedName: DEFAULT_FILENAME,
    types: [{ description: "일정 데이터 JSON", accept: { "application/json": [".json"] } }],
  });
  return { supported: true, fileName: boundFileHandle.name };
}

export async function loadFromPickedLocalFile() {
  if (!window.showOpenFilePicker) {
    throw new Error("이 브라우저는 직접 파일 열기를 지원하지 않습니다.");
  }
  const [handle] = await window.showOpenFilePicker({
    multiple: false,
    types: [{ description: "일정 데이터 JSON", accept: { "application/json": [".json"] } }],
  });
  boundFileHandle = handle;

  const file = await handle.getFile();
  const parsed = JSON.parse(await file.text());

  if (!Array.isArray(parsed.schedules)) {
    throw new Error("올바른 일정 데이터 JSON 파일이 아닙니다.");
  }
  return { fileName: handle.name, schedules: parsed.schedules };
}

export async function saveToBoundLocalFile(schedules) {
  const payload = {
    app: "smart-schedule-nav",
    version: 1,
    updatedAt: new Date().toISOString(),
    schedules,
  };
  const jsonText = JSON.stringify(payload, null, 2);

  if (window.showSaveFilePicker) {
    if (!boundFileHandle) {
      await pickLocalSaveTarget();
    }
    const writable = await boundFileHandle.createWritable();
    await writable.write(jsonText);
    await writable.close();
    return { mode: "BOUND_FILE", fileName: boundFileHandle.name };
  }

  // 미지원 브라우저 fallback: JSON 파일 다운로드
  const blob = new Blob([jsonText], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = DEFAULT_FILENAME;
  a.click();
  URL.revokeObjectURL(url);
  return { mode: "DOWNLOAD_ONLY", fileName: DEFAULT_FILENAME };
}

export function clearBoundLocalFile() {
  boundFileHandle = null;
}