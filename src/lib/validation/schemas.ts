import { z } from 'zod';

export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters')
  .max(30, 'Username must be at most 30 characters')
  .regex(
    /^[a-zA-Z0-9_.]+$/,
    'Username may only contain letters, numbers, underscores, and dots',
  )
  .transform((v) => v.toLowerCase());

export const registerSchema = z.object({
  username: usernameSchema,
  email: z
    .string()
    .trim()
    .email('Invalid email address')
    .max(255)
    .transform((v) => v.toLowerCase()),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
  displayName: z.string().trim().min(2).max(80),
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(255), // email or @username
  password: z.string().min(1).max(128),
});

export const presignUploadSchema = z.object({
  kind: z.enum(['video', 'thumbnail', 'avatar']),
  mimeType: z.string().trim().min(3).max(64),
  extension: z.string().trim().min(2).max(10),
  fileSize: z.number().int().positive(),
  durationSeconds: z.number().positive().max(60).optional(),
});

export const publishVideoSchema = z.object({
  videoTicketId: z.string().uuid(),
  videoUrl: z.string().trim().min(1).max(2048),
  thumbnailTicketId: z.string().uuid().optional().nullable(),
  thumbnailUrl: z.string().trim().max(2048).optional().nullable(),
  caption: z.string().max(500).default(''),
  privacy: z.enum(['public', 'followers', 'private']).default('public'),
  allowComments: z.boolean().default(true),
  durationSeconds: z.number().min(0.5).max(60),
  width: z.number().int().min(120).max(4320).default(1080),
  height: z.number().int().min(120).max(4320).default(1920),
  soundMode: z.enum(['original', 'existing']).default('original'),
  soundId: z.string().uuid().optional().nullable(),
  customSoundTitle: z.string().max(120).optional().nullable(),
});

export const updateVideoSchema = z.object({
  caption: z.string().max(500).optional(),
  privacy: z.enum(['public', 'followers', 'private']).optional(),
  allowComments: z.boolean().optional(),
});

export const createCommentSchema = z.object({
  content: z.string().trim().min(1, 'Comment cannot be empty').max(500),
  parentId: z.string().uuid().optional().nullable(),
});

export const recordViewSchema = z.object({
  watchSeconds: z.number().min(0).max(300).default(1),
});

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(80).optional(),
  bio: z.string().max(300).optional(),
  showLikedVideos: z.boolean().optional(),
  avatarTicketId: z.string().uuid().optional().nullable(),
  avatarUrl: z.string().max(2048).optional().nullable(),
});

export const createReportSchema = z
  .object({
    targetType: z.enum(['video', 'comment', 'user']),
    targetVideoId: z.string().uuid().optional().nullable(),
    targetCommentId: z.string().uuid().optional().nullable(),
    targetUserId: z.string().uuid().optional().nullable(),
    reason: z.enum(['spam', 'harassment', 'unsafe', 'copyright', 'other']),
    details: z.string().max(500).default(''),
  })
  .refine(
    (data) => {
      if (data.targetType === 'video') return Boolean(data.targetVideoId);
      if (data.targetType === 'comment') return Boolean(data.targetCommentId);
      if (data.targetType === 'user') return Boolean(data.targetUserId);
      return false;
    },
    { message: 'Target identifier is required for the selected report targetType.' },
  );

export const moderateReportSchema = z.object({
  action: z.enum(['dismiss', 'remove_target', 'suspend_user']),
  resolutionNote: z.string().max(300).optional(),
});

export const feedCursorSchema = z.object({
  score: z.number().optional(),
  createdAt: z.string().datetime(),
  id: z.string().uuid(),
});
