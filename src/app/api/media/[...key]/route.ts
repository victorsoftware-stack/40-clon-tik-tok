import fs from 'node:fs/promises';
import { NextResponse } from 'next/server';
import { resolveSafeLocalFilePath } from '@/lib/storage/adapter';

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export async function GET(
  request: Request,
  context: { params: Promise<{ key: string[] }> },
) {
  const { key } = await context.params;
  const joinedKey = (key || []).join('/');
  const safePath = resolveSafeLocalFilePath(joinedKey);

  if (!safePath) {
    return NextResponse.json({ error: 'Invalid media key' }, { status: 400 });
  }

  const extMatch = joinedKey.toLowerCase().match(/\.[a-z0-9]{2,5}$/);
  const contentType = (extMatch && MIME_BY_EXT[extMatch[0]]) || 'application/octet-stream';

  let stat;
  try {
    stat = await fs.stat(safePath);
    if (!stat.isFile()) {
      return NextResponse.json({ error: 'Media not found' }, { status: 404 });
    }
  } catch {
    return NextResponse.json({ error: 'Media not found' }, { status: 404 });
  }

  const totalSize = stat.size;
  const rangeHeader = request.headers.get('range');

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
      if (start >= 0 && start <= end && start < totalSize) {
        const chunkLength = end - start + 1;
        const fh = await fs.open(safePath, 'r');
        try {
          const buf = Buffer.alloc(chunkLength);
          await fh.read(buf, 0, chunkLength, start);
          return new NextResponse(buf, {
            status: 206,
            headers: {
              'Content-Type': contentType,
              'Content-Length': String(chunkLength),
              'Content-Range': `bytes ${start}-${end}/${totalSize}`,
              'Accept-Ranges': 'bytes',
              'X-Content-Type-Options': 'nosniff',
              'Cache-Control': 'public, max-age=3600',
            },
          });
        } finally {
          await fh.close();
        }
      }
    }
  }

  const fullBuf = await fs.readFile(safePath);
  return new NextResponse(fullBuf, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(totalSize),
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
