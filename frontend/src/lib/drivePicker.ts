import { request } from "./api";
import { getSessionRevision } from "./session";
import { MAX_DRIVE_SELECTION, selectedDriveIds } from "./driveSelection";

type PickerData = { action: string; docs?: { id: string }[] };
interface PickerBuilder {
  setOrigin(origin: string): PickerBuilder;
  enableFeature(feature: string): PickerBuilder;
  setMaxItems(count: number): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setAppId(id: string): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  addView(view: unknown): PickerBuilder;
  setCallback(callback: (data: PickerData) => void): PickerBuilder;
  build(): { setVisible(value: boolean): void };
}
interface PickerView {
  setIncludeFolders(value: boolean): PickerView;
  setSelectFolderEnabled(value: boolean): PickerView;
  setMimeTypes(value: string): PickerView;
}
declare global {
  interface Window {
    gapi?: {
      load(
        name: string,
        options: { callback: () => void; onerror: () => void },
      ): void;
    };
    google?: {
      picker: {
        PickerBuilder: new () => PickerBuilder;
        DocsView: new () => PickerView;
        Action: { PICKED: string; CANCEL: string };
        Feature: { MULTISELECT_ENABLED: string };
      };
    };
  }
}
let loading: Promise<void> | undefined;
function loadPicker() {
  if (!loading)
    loading = new Promise<void>((resolve, reject) => {
      const ready = () =>
        window.gapi?.load("picker", {
          callback: resolve,
          onerror: () => reject(new Error("Google Picker could not load")),
        });
      if (window.gapi) return ready();
      const script = document.createElement("script");
      script.src = "https://apis.google.com/js/api.js";
      script.async = true;
      script.onload = ready;
      script.onerror = () => reject(new Error("Google script could not load"));
      document.head.appendChild(script);
    }).catch((e) => {
      loading = undefined;
      throw e;
    });
  return loading;
}
export async function pickDriveFiles(
  onPick: (ids: string[]) => void | Promise<void>,
  mimeTypes?: string,
) {
  const revision = getSessionRevision();
  await loadPicker();
  const data = await request<{
    access_token: string;
    developer_key: string;
    app_id: string;
  }>("/drive/picker-token");
  const picker = window.google?.picker;
  if (!picker) throw new Error("Google Picker is unavailable");
  const view = new picker.DocsView()
    .setIncludeFolders(false)
    .setSelectFolderEnabled(false)
    .setMimeTypes(
      mimeTypes ||
        "application/vnd.google-apps.document,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown",
    );
  await new Promise<void>((resolve, reject) => { new picker.PickerBuilder()
    .setOrigin(window.location.origin)
    .enableFeature(picker.Feature.MULTISELECT_ENABLED)
    .setMaxItems(MAX_DRIVE_SELECTION)
    .setDeveloperKey(data.developer_key)
    .setAppId(data.app_id)
    .setOAuthToken(data.access_token)
    .addView(view)
    .setCallback((value) => {
      if (value.action === picker.Action.CANCEL) return resolve();
      if (value.action !== picker.Action.PICKED) return;
      if (revision !== getSessionRevision()) return reject(new Error("Your session changed. Open the file picker again."));
      try {
        const ids = selectedDriveIds(value.docs || []);
        if (!ids.length) return resolve();
        Promise.resolve(onPick(ids)).then(resolve, reject);
      } catch (error) { reject(error); }
    })
    .build()
    .setVisible(true);
  });
}
