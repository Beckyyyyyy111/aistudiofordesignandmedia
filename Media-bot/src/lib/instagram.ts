// "Instagram API with Instagram Login" — no Facebook Page linkage needed.
// All calls go against graph.instagram.com, not graph.facebook.com.
const API_BASE = "https://graph.instagram.com";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

async function graphPost<T>(path: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`${API_BASE}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Instagram API error (${res.status}): ${JSON.stringify(data)}`);
  }
  return data as T;
}

async function graphGet<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`${API_BASE}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Instagram Graph API error (${res.status}): ${JSON.stringify(data)}`);
  }
  return data as T;
}

async function waitUntilContainerReady(containerId: string, accessToken: string): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const { status_code } = await graphGet<{ status_code: string }>(containerId, {
      fields: "status_code",
      access_token: accessToken,
    });

    if (status_code === "FINISHED") return;
    if (status_code === "ERROR") throw new Error("Instagram media container failed processing");

    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error("Instagram media container did not finish processing in time");
}

/** Publishes a single image to an Instagram Business/Creator account's feed. imageUrl must be publicly reachable. */
export async function publishImageToInstagram(imageUrl: string, caption: string): Promise<string> {
  const igUserId = requireEnv("IG_USER_ID");
  const accessToken = requireEnv("IG_ACCESS_TOKEN");

  const { id: containerId } = await graphPost<{ id: string }>(`${igUserId}/media`, {
    image_url: imageUrl,
    caption,
    access_token: accessToken,
  });

  await waitUntilContainerReady(containerId, accessToken);

  const { id: mediaId } = await graphPost<{ id: string }>(`${igUserId}/media_publish`, {
    creation_id: containerId,
    access_token: accessToken,
  });

  return mediaId;
}

/** Publishes a multi-image carousel post (2-10 slides). imageUrls must be publicly reachable, in slide order. */
export async function publishCarouselToInstagram(imageUrls: string[], caption: string): Promise<string> {
  if (imageUrls.length < 2 || imageUrls.length > 10) {
    throw new Error(`Instagram carousels need 2-10 images, got ${imageUrls.length}`);
  }

  const igUserId = requireEnv("IG_USER_ID");
  const accessToken = requireEnv("IG_ACCESS_TOKEN");

  const childIds: string[] = [];
  for (const imageUrl of imageUrls) {
    const { id } = await graphPost<{ id: string }>(`${igUserId}/media`, {
      image_url: imageUrl,
      is_carousel_item: "true",
      access_token: accessToken,
    });
    await waitUntilContainerReady(id, accessToken);
    childIds.push(id);
  }

  const { id: parentId } = await graphPost<{ id: string }>(`${igUserId}/media`, {
    media_type: "CAROUSEL",
    children: childIds.join(","),
    caption,
    access_token: accessToken,
  });
  await waitUntilContainerReady(parentId, accessToken);

  const { id: mediaId } = await graphPost<{ id: string }>(`${igUserId}/media_publish`, {
    creation_id: parentId,
    access_token: accessToken,
  });

  return mediaId;
}
