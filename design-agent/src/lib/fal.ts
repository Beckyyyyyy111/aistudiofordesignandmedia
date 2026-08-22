export interface FalImage {
  url: string;
  width?: number;
  height?: number;
}

export type ImageSize = string | { width: number; height: number };

export async function falGenerateImage(
  prompt: string,
  opts: { model?: string; imageSize?: ImageSize; numImages?: number } = {}
): Promise<FalImage[]> {
  const apiKey = process.env.FAL_KEY;
  if (!apiKey) throw new Error("FAL_KEY is not set");

  const model = opts.model ?? process.env.FAL_IMAGE_MODEL ?? "fal-ai/flux/dev";

  const res = await fetch(`https://fal.run/${model}`, {
    method: "POST",
    headers: {
      Authorization: `Key ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      prompt,
      image_size: opts.imageSize ?? "square_hd",
      num_images: opts.numImages ?? 1,
    }),
  });

  if (!res.ok) {
    throw new Error(`fal generation failed (${res.status}): ${await res.text()}`);
  }

  const data = (await res.json()) as { images: FalImage[] };
  return data.images;
}

export async function downloadImage(url: string, destPath: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download image (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  const { writeFile } = await import("node:fs/promises");
  await writeFile(destPath, buf);
}
