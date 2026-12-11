/**
 * The Download image form (catalogue C26): format, size preset or custom size, sharpness and Clean, then Save image.
 * The image is drawn from a hidden copy of the chart, so the chart on the page does not change.
 */
import { useState } from "react";
import type { ChartImageSource } from "./Chart.js";
import { IMAGE_SIZES, MAX_SIZE, MIN_SIZE, renderImage, type ImageFormat } from "./imageExport.js";

/** Today's date as YYYY-MM-DD in the user's time zone (for file names and the source line). */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function saveFile(name: string, url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
}

export function DownloadImage(props: {
  source: { current: ChartImageSource | null };
  /** The file name without extension. */
  fileName: string;
  /** "aeroprice, <file name>, engine <version>"; the date is added when the image is saved. */
  sourceNote: string;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<ImageFormat>("png");
  const [preset, setPreset] = useState(0);
  const [custom, setCustom] = useState({ width: 1600, height: 900 });
  const [ratio, setRatio] = useState(2);
  const [clean, setClean] = useState(true);
  const [status, setStatus] = useState("");
  const isCustom = preset === -1;
  const size = isCustom ? custom : IMAGE_SIZES[preset]!;
  const valid = size.width >= MIN_SIZE && size.width <= MAX_SIZE && size.height >= MIN_SIZE && size.height <= MAX_SIZE;

  function save() {
    const chart = props.source.current;
    if (!chart || !valid) return;
    setStatus("Preparing image…");
    // Let the status line show before the (synchronous) drawing.
    setTimeout(() => {
      try {
        const options = { width: size.width, height: size.height, clean, source: `Source: ${props.sourceNote}, ${today()}`, zoom: chart.zoom() };
        const out = renderImage(chart.option(), options, format, ratio);
        if (format === "svg") {
          const url = URL.createObjectURL(new Blob([out], { type: "image/svg+xml" }));
          saveFile(`${props.fileName}.svg`, url);
          URL.revokeObjectURL(url);
        } else saveFile(`${props.fileName}.png`, out);
        setStatus("Image saved.");
      } catch (e) {
        setStatus(`Could not save the image: ${e instanceof Error ? e.message : String(e)}`);
      }
    }, 0);
  }

  return (
    <div className="download-image panel">
      <div className="controls">
        <label>
          Format
          <select value={format} onChange={(e) => setFormat(e.target.value as ImageFormat)}>
            <option value="png">PNG</option>
            <option value="svg">SVG</option>
          </select>
        </label>
        <label>
          Size
          <select value={preset} onChange={(e) => setPreset(Number(e.target.value))}>
            {IMAGE_SIZES.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}
            <option value={-1}>Custom</option>
          </select>
        </label>
        {isCustom && (
          <>
            <label>
              Width (px)
              <input type="number" min={MIN_SIZE} max={MAX_SIZE} value={custom.width} onChange={(e) => setCustom({ ...custom, width: Number(e.target.value) })} />
            </label>
            <label>
              Height (px)
              <input type="number" min={MIN_SIZE} max={MAX_SIZE} value={custom.height} onChange={(e) => setCustom({ ...custom, height: Number(e.target.value) })} />
            </label>
          </>
        )}
        {format === "png" && (
          <label>
            Sharpness
            <select value={ratio} onChange={(e) => setRatio(Number(e.target.value))}>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
              <option value={3}>3×</option>
            </select>
          </label>
        )}
        <label className="check">
          <input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} />
          Clean (no toolbar or slider)
        </label>
      </div>
      <div className="actions">
        <button className="primary" disabled={!valid} onClick={save}>Save image</button>
        <button onClick={props.onClose}>Close</button>
        <span className="hint">{valid ? status : `Width and height must be ${MIN_SIZE} to ${MAX_SIZE} px.`}</span>
      </div>
    </div>
  );
}
