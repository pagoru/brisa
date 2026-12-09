/** Settings > Preview: forget the cookies and storage the preview browser kept. */
import { invoke } from "@tauri-apps/api/core";
import { ask, message } from "@tauri-apps/plugin-dialog";

export function PreviewDataPanel() {
  const clear = async () => {
    const sure = await ask("Delete cookies, local storage and other site data of every previewed page? Open previews reload.", {
      title: "Clear preview data",
      okLabel: "Clear",
    });
    if (!sure) return;
    await invoke("chrome_clear").then(
      () => message("Preview data cleared.", { title: "Preview" }),
      (e) => message(String(e), { title: "Preview", kind: "error" }),
    );
  };
  return (
    <div className="group">
      <div className="option">
        <div className="about">
          <div className="title">Site data</div>
          <p>Cookies and local storage are kept between runs, per site (host and port).</p>
        </div>
        <button className="action" onClick={() => void clear()}>Clear preview data</button>
      </div>
    </div>
  );
}
