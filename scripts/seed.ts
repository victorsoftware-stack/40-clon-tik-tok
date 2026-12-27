import fs from 'node:fs/promises';
import path from 'node:path';
import { put } from '@vercel/blob';
import { config as loadEnv } from 'dotenv';
import { count, inArray } from 'drizzle-orm';
import { closeDb, getDb } from '../src/db';
import {
  bookmarks,
  comments,
  follows,
  hashtags,
  notifications,
  reports,
  sounds,
  users,
  videoHashtags,
  videoLikes,
  videos,
} from '../src/db/schema';
import { hashPassword } from '../src/lib/auth/password';
import { extractHashtags } from '../src/lib/security/sanitize';

loadEnv({ path: '.env.local' });
loadEnv();

async function resolveDemoAssetUrls(clipId: string): Promise<{
  videoUrl: string;
  thumbnailUrl: string;
  storageKey: string;
  sizeBytes: number;
}> {
  const demoDir = path.resolve(process.cwd(), 'public', 'demo');
  const videoFile = path.join(demoDir, `${clipId}.webm`);
  const posterFile = path.join(demoDir, `${clipId}.png`);
  const videoBuf = await fs.readFile(videoFile);
  const posterBuf = await fs.readFile(posterFile);

  if (process.env.BLOB_READ_WRITE_TOKEN && process.env.SEED_SKIP_BLOB !== 'true') {
    try {
      const videoBlob = await put(`seed/${clipId}.webm`, videoBuf, {
        access: 'public',
        contentType: 'video/webm',
        addRandomSuffix: false,
        allowOverwrite: true,
      });
      const posterBlob = await put(`seed/${clipId}.png`, posterBuf, {
        access: 'public',
        contentType: 'image/png',
        addRandomSuffix: false,
        allowOverwrite: true,
      });
      return {
        videoUrl: videoBlob.url,
        thumbnailUrl: posterBlob.url,
        storageKey: `seed/${clipId}.webm`,
        sizeBytes: videoBuf.byteLength,
      };
    } catch (err) {
      console.warn(`Vercel Blob upload skipped for ${clipId}, falling back to /demo:`, err);
    }
  }

  return {
    videoUrl: `/demo/${clipId}.webm`,
    thumbnailUrl: `/demo/${clipId}.png`,
    storageKey: `demo/${clipId}.webm`,
    sizeBytes: videoBuf.byteLength,
  };
}

async function seedDatabase() {
  const db = getDb();
  console.log('Seeding PulseReel database with creators, 9:16 videos, sounds, and social graph...');

  const [existingVideoCount] = await db.select({ value: count() }).from(videos);
  if ((existingVideoCount?.value ?? 0) > 0 && process.env.SEED_FORCE !== 'true') {
    console.log('Seed videos already present. Skipping duplicate seed.');
    await closeDb();
    return;
  }

  // Prepare media assets before transaction
  const [asset1, asset2, asset3, asset4, asset5] = await Promise.all([
    resolveDemoAssetUrls('clip-1'),
    resolveDemoAssetUrls('clip-2'),
    resolveDemoAssetUrls('clip-3'),
    resolveDemoAssetUrls('clip-4'),
    resolveDemoAssetUrls('clip-5'),
  ]);

  const demoPasswordHash = await hashPassword('PulseDemo2026!');

  const seedUsernames = [
    'admin_pulse',
    'mod_sofia',
    'valeria.beats',
    'mateo.visuals',
    'camila.dance',
    'lucas.tech',
  ];

  await db.transaction(async (tx) => {
    // Clean partial seed users if videos table was empty
    await tx.delete(users).where(inArray(users.username, seedUsernames));

    const insertedUsers = await tx
      .insert(users)
      .values([
        {
          username: 'admin_pulse',
          email: 'admin@pulsereel.demo',
          passwordHash: demoPasswordHash,
          displayName: 'PulseReel Admin',
          bio: 'Equipo oficial de seguridad y arquitectura de PulseReel.',
          role: 'ADMIN',
          showLikedVideos: true,
        },
        {
          username: 'mod_sofia',
          email: 'sofia@pulsereel.demo',
          passwordHash: demoPasswordHash,
          displayName: 'Sofía Moderación',
          bio: 'Moderadora de comunidad y confianza digital en PulseReel.',
          role: 'MODERATOR',
          showLikedVideos: false,
        },
        {
          username: 'valeria.beats',
          email: 'valeria@pulsereel.demo',
          passwordHash: demoPasswordHash,
          displayName: 'Valeria Beats',
          bio: 'Productora electrónica · Sintetizadores modulares y ritmos nocturnos 🎧',
          role: 'USER',
          showLikedVideos: true,
          followersCount: 3,
          followingCount: 2,
          likesReceivedCount: 3,
        },
        {
          username: 'mateo.visuals',
          email: 'mateo@pulsereel.demo',
          passwordHash: demoPasswordHash,
          displayName: 'Mateo Visuals',
          bio: 'Director audiovisual 9:16 · Color grading y luces de neón urbanas 🎬',
          role: 'USER',
          showLikedVideos: false,
          followersCount: 2,
          followingCount: 2,
          likesReceivedCount: 2,
        },
        {
          username: 'camila.dance',
          email: 'camila@pulsereel.demo',
          passwordHash: demoPasswordHash,
          displayName: 'Camila Groove',
          bio: 'Coreografías urbanas y sesiones de estudio en una sola toma ✨',
          role: 'USER',
          showLikedVideos: true,
          followersCount: 2,
          followingCount: 2,
          likesReceivedCount: 1,
        },
        {
          username: 'lucas.tech',
          email: 'lucas@pulsereel.demo',
          passwordHash: demoPasswordHash,
          displayName: 'Lucas ShaderLab',
          bio: 'Arte generativo audio-reactivo, WebGL y código creativo ⚡',
          role: 'USER',
          showLikedVideos: true,
          followersCount: 1,
          followingCount: 2,
          likesReceivedCount: 1,
        },
      ])
      .returning();

    const byUsername = new Map(insertedUsers.map((u) => [u.username, u]));
    const valeria = byUsername.get('valeria.beats')!;
    const mateo = byUsername.get('mateo.visuals')!;
    const camila = byUsername.get('camila.dance')!;
    const lucas = byUsername.get('lucas.tech')!;

    const insertedSounds = await tx
      .insert(sounds)
      .values([
        {
          title: 'Neon Pulse 128 BPM (Original Studio)',
          artistName: 'Valeria Beats',
          creatorId: valeria.id,
          isOriginal: true,
          durationSeconds: 2.6,
          usageCount: 2,
        },
        {
          title: 'Cyber Sunset Anamorphic Theme',
          artistName: 'Mateo Visuals',
          creatorId: mateo.id,
          isOriginal: true,
          durationSeconds: 2.6,
          usageCount: 1,
        },
        {
          title: 'Shader Wave Reactive Loop',
          artistName: 'Lucas ShaderLab',
          creatorId: lucas.id,
          isOriginal: false,
          durationSeconds: 2.6,
          usageCount: 1,
        },
        {
          title: 'Afterhours Lo-Fi Tape #05',
          artistName: 'Valeria Beats',
          creatorId: valeria.id,
          isOriginal: true,
          durationSeconds: 2.6,
          usageCount: 1,
        },
      ])
      .returning();

    const [soundNeon, soundSunset, soundShader, soundLofi] = insertedSounds;
    const now = Date.now();

    const insertedVideos = await tx
      .insert(videos)
      .values([
        {
          authorId: valeria.id,
          soundId: soundNeon!.id,
          caption:
            'Probando este patch modular a 128 BPM en el estudio nocturno 🎛️ #pulsereel #beats #neonstudio #musica',
          videoUrl: asset1.videoUrl,
          thumbnailUrl: asset1.thumbnailUrl,
          storageKey: asset1.storageKey,
          mimeType: 'video/webm',
          sizeBytes: asset1.sizeBytes,
          durationSeconds: 2.6,
          width: 540,
          height: 960,
          privacy: 'public',
          allowComments: true,
          viewsCount: 420,
          likesCount: 2,
          commentsCount: 2,
          bookmarksCount: 1,
          sharesCount: 18,
          createdAt: new Date(now - 1000 * 60 * 45),
        },
        {
          authorId: mateo.id,
          soundId: soundSunset!.id,
          caption:
            'Contraste cian y coral para tomas nocturnas verticales en 9:16 🎬 #cinematografia #visualart #pulsereel #colorgrading',
          videoUrl: asset2.videoUrl,
          thumbnailUrl: asset2.thumbnailUrl,
          storageKey: asset2.storageKey,
          mimeType: 'video/webm',
          sizeBytes: asset2.sizeBytes,
          durationSeconds: 2.6,
          width: 540,
          height: 960,
          privacy: 'public',
          allowComments: true,
          viewsCount: 315,
          likesCount: 2,
          commentsCount: 1,
          bookmarksCount: 1,
          sharesCount: 9,
          createdAt: new Date(now - 1000 * 60 * 90),
        },
        {
          authorId: camila.id,
          soundId: soundNeon!.id,
          caption:
            'Coreografía improvisada usando el beat de @valeria.beats 🔥 #dance #ritmo #pulsereel #beats',
          videoUrl: asset3.videoUrl,
          thumbnailUrl: asset3.thumbnailUrl,
          storageKey: asset3.storageKey,
          mimeType: 'video/webm',
          sizeBytes: asset3.sizeBytes,
          durationSeconds: 2.6,
          width: 540,
          height: 960,
          privacy: 'public',
          allowComments: true,
          viewsCount: 280,
          likesCount: 1,
          commentsCount: 1,
          bookmarksCount: 1,
          sharesCount: 14,
          createdAt: new Date(now - 1000 * 60 * 150),
        },
        {
          authorId: lucas.id,
          soundId: soundShader!.id,
          caption:
            'Ondas reactivas generadas en tiempo real a 60fps ⚡ #creativecoding #shaders #visualart #pulsereel',
          videoUrl: asset4.videoUrl,
          thumbnailUrl: asset4.thumbnailUrl,
          storageKey: asset4.storageKey,
          mimeType: 'video/webm',
          sizeBytes: asset4.sizeBytes,
          durationSeconds: 2.6,
          width: 540,
          height: 960,
          privacy: 'public',
          allowComments: true,
          viewsCount: 195,
          likesCount: 1,
          commentsCount: 0,
          bookmarksCount: 0,
          sharesCount: 6,
          createdAt: new Date(now - 1000 * 60 * 210),
        },
        {
          authorId: valeria.id,
          soundId: soundLofi!.id,
          caption:
            'Adelanto exclusivo solo para seguidores del nuevo EP lo-fi 🌙 #lofi #neonstudio #exclusivo',
          videoUrl: asset5.videoUrl,
          thumbnailUrl: asset5.thumbnailUrl,
          storageKey: asset5.storageKey,
          mimeType: 'video/webm',
          sizeBytes: asset5.sizeBytes,
          durationSeconds: 2.6,
          width: 540,
          height: 960,
          privacy: 'followers',
          allowComments: true,
          viewsCount: 64,
          likesCount: 1,
          commentsCount: 0,
          bookmarksCount: 0,
          sharesCount: 2,
          createdAt: new Date(now - 1000 * 60 * 25),
        },
      ])
      .returning();

    const tagCounts = new Map<string, string[]>();
    for (const v of insertedVideos) {
      for (const tag of extractHashtags(v.caption)) {
        const list = tagCounts.get(tag) ?? [];
        list.push(v.id);
        tagCounts.set(tag, list);
      }
    }

    for (const [tag, videoIds] of tagCounts.entries()) {
      const [h] = await tx
        .insert(hashtags)
        .values({ tag, videosCount: videoIds.length })
        .onConflictDoNothing()
        .returning();
      if (h) {
        await tx
          .insert(videoHashtags)
          .values(videoIds.map((videoId) => ({ videoId, hashtagId: h.id })))
          .onConflictDoNothing();
      }
    }

    await tx.insert(follows).values([
      { followerId: mateo.id, followingId: valeria.id },
      { followerId: camila.id, followingId: valeria.id },
      { followerId: lucas.id, followingId: valeria.id },
      { followerId: valeria.id, followingId: mateo.id },
      { followerId: valeria.id, followingId: camila.id },
      { followerId: camila.id, followingId: mateo.id },
      { followerId: mateo.id, followingId: camila.id },
      { followerId: lucas.id, followingId: camila.id },
      { followerId: camila.id, followingId: lucas.id },
    ]);

    const v1 = insertedVideos[0]!;
    const v2 = insertedVideos[1]!;
    const v3 = insertedVideos[2]!;
    const v4 = insertedVideos[3]!;
    const v5 = insertedVideos[4]!;

    await tx.insert(videoLikes).values([
      { userId: mateo.id, videoId: v1.id },
      { userId: camila.id, videoId: v1.id },
      { userId: valeria.id, videoId: v2.id },
      { userId: lucas.id, videoId: v2.id },
      { userId: valeria.id, videoId: v3.id },
      { userId: mateo.id, videoId: v4.id },
      { userId: mateo.id, videoId: v5.id },
    ]);

    await tx.insert(bookmarks).values([
      { userId: mateo.id, videoId: v1.id },
      { userId: valeria.id, videoId: v2.id },
      { userId: lucas.id, videoId: v3.id },
    ]);

    const [rootComment1] = await tx
      .insert(comments)
      .values({
        videoId: v1.id,
        authorId: mateo.id,
        content: '¡Ese bajo modular suena brutal para una secuencia nocturna!',
        repliesCount: 1,
      })
      .returning();

    await tx.insert(comments).values([
      {
        videoId: v1.id,
        authorId: valeria.id,
        parentId: rootComment1!.id,
        content: '¡Gracias @mateo.visuals! Cuando quieras armamos colaboración audiovisual.',
      },
      {
        videoId: v2.id,
        authorId: camila.id,
        content: 'La paleta cian y coral quedó increíble en formato vertical.',
      },
      {
        videoId: v3.id,
        authorId: valeria.id,
        content: '¡Qué energía usar mi pista así! 🔥',
      },
    ]);

    await tx.insert(notifications).values([
      {
        recipientId: valeria.id,
        actorId: mateo.id,
        type: 'follow',
      },
      {
        recipientId: valeria.id,
        actorId: mateo.id,
        type: 'comment',
        videoId: v1.id,
        commentId: rootComment1!.id,
        previewText: '¡Ese bajo modular suena brutal para una secuencia nocturna!',
      },
      {
        recipientId: valeria.id,
        actorId: camila.id,
        type: 'mention',
        videoId: v3.id,
        previewText: 'Coreografía improvisada usando el beat de @valeria.beats 🔥',
      },
    ]);

    await tx.insert(reports).values({
      reporterId: lucas.id,
      targetType: 'video',
      targetVideoId: v2.id,
      targetUserId: mateo.id,
      reason: 'copyright',
      details: 'Reporte de demostración para verificar revisión RBAC en el panel de moderación.',
      status: 'pending',
    });
  });

  console.log('PulseReel database seeded successfully (including Vercel Blob demo uploads)!');
  await closeDb();
}

seedDatabase().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
