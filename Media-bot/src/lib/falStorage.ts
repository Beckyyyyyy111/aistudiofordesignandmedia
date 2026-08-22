/** Uploads a local file buffer to fal's storage and returns a public URL. */
export async function uploadToFalStorage(
  buffer: Buffer,
  filename: string,
  contentType: string
): Promise<string> {
  const apiKey = process.env.FAL_KEY;
  if (!apiKey) throw new Error("FAL_KEY is not set");

  const initiateRes = await fetch(
    "https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3",
    {
      method: "POST",
      headers: {
        Authorization: `Key ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content_type: contentType, file_name: filename }),
    }
  );

  if (!initiateRes.ok) {
    throw new Error(`fal storage initiate failed (${initiateRes.status}): ${await initiateRes.text()}`);
  }

  const { upload_url: uploadUrl, file_url: fileUrl } = (await initiateRes.json()) as {
    upload_url: string;
    file_url: string;
  };

  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: new Uint8Array(buffer),
  });

  if (!putRes.ok) {
    throw new Error(`fal storage upload failed (${putRes.status}): ${await putRes.text()}`);
  }

  return fileUrl;
}
