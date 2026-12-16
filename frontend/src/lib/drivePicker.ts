import { request } from "./api";

type PickerData = { action: string; docs?: { id: string }[] };
interface PickerBuilder {
  setOrigin(origin: string): PickerBuilder;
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
export async function pickDriveFile(
  onPick: (id: string) => void,
  mimeTypes?: string,
) {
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
  new picker.PickerBuilder()
    .setOrigin(window.location.origin)
    .setDeveloperKey(data.developer_key)
    .setAppId(data.app_id)
    .setOAuthToken(data.access_token)
    .addView(view)
    .setCallback((value) => {
      if (value.action === picker.Action.PICKED && value.docs?.[0])
        onPick(value.docs[0].id);
    })
    .build()
    .setVisible(true);
}
