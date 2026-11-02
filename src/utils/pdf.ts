import { paginatePdf } from "paginate-pdf";

export async function getBase64ImageFromUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Failed to load image");
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result as string), false);
    reader.onerror = () => reject(new Error("Failed to read image"));
    reader.readAsDataURL(blob);
  });
}
export async function htmlToPdfBase64(html: string): Promise<string> {
  // Full HTML document so the preview's own <style> tags apply
  const doc = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Offer Letter</title></head>
<body style="margin:0;padding:0;background:#fff;">${html}</body>
</html>`;

  const container = document.createElement("div");
  container.style.position = "fixed";
  container.style.left = "-99999px";
  container.style.top = "0";
  container.style.width = "794px";
  container.style.background = "#fff";
  container.innerHTML = doc;
  document.body.appendChild(container);

  try {
    // wait for images
    const imgs = Array.from(container.querySelectorAll("img"));
    await Promise.all(imgs.map((img) =>
      new Promise<void>((res) => {
        if (img.complete) return res();
        img.onload = () => res();
        img.onerror = () => res();
      })
    ));

    const result = await paginatePdf(container, {
      save: false,
      format: "a4",
      marginMm: 15,
      scale: 2,
    });

    const blob = result.blob();
    const buf = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < buf.length; i++) binary += String.fromCharCode(buf[i]);
    return btoa(binary);
  } finally {
    document.body.removeChild(container);
  }
}