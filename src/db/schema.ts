import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', ['USER', 'MODERATOR', 'ADMIN']);
export const videoPrivacyEnum = pgEnum('video_privacy', ['public', 'followers', 'private']);
export const notificationTypeEnum = pgEnum('notification_type', [
  'follow',
  'like_video',
  'comment',
  'reply',
  'mention',
]);
export const reportTargetTypeEnum = pgEnum('report_target_type', ['video', 'comment', 'user']);
export const reportStatusEnum = pgEnum('report_status', ['pending', 'resolved', 'dismissed']);
export const uploadKindEnum = pgEnum('upload_kind', ['video', 'thumbnail', 'avatar']);
export const uploadTicketStatusEnum = pgEnum('upload_ticket_status', [
  'pending',
  'consumed',
  'expired',
]);

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    username: varchar('username', { length: 30 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    displayName: varchar('display_name', { length: 80 }).notNull(),
    bio: varchar('bio', { length: 300 }).notNull().default(''),
    avatarUrl: text('avatar_url'),
    role: userRoleEnum('role').notNull().default('USER'),
    showLikedVideos: boolean('show_liked_videos').notNull().default(false),
    isSuspended: boolean('is_suspended').notNull().default(false),
    followersCount: integer('followers_count').notNull().default(0),
    followingCount: integer('following_count').notNull().default(0),
    likesReceivedCount: integer('likes_received_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('users_username_uq').on(table.username),
    uniqueIndex('users_email_uq').on(table.email),
    index('users_created_at_idx').on(table.createdAt.desc()),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 128 }).notNull(),
    ipAddress: varchar('ip_address', { length: 64 }),
    userAgent: varchar('user_agent', { length: 255 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sessions_token_hash_uq').on(table.tokenHash),
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
);

export const sounds = pgTable(
  'sounds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: varchar('title', { length: 120 }).notNull(),
    artistName: varchar('artist_name', { length: 80 }).notNull(),
    creatorId: uuid('creator_id').references(() => users.id, { onDelete: 'set null' }),
    audioUrl: text('audio_url'),
    coverUrl: text('cover_url'),
    isOriginal: boolean('is_original').notNull().default(true),
    durationSeconds: real('duration_seconds').notNull().default(15),
    usageCount: integer('usage_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('sounds_usage_created_idx').on(table.usageCount.desc(), table.createdAt.desc()),
    index('sounds_creator_id_idx').on(table.creatorId),
    index('sounds_title_idx').on(table.title),
  ],
);

export const videos = pgTable(
  'videos',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    soundId: uuid('sound_id').references(() => sounds.id, { onDelete: 'set null' }),
    caption: varchar('caption', { length: 500 }).notNull().default(''),
    videoUrl: text('video_url').notNull(),
    thumbnailUrl: text('thumbnail_url'),
    storageKey: varchar('storage_key', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 32 }).notNull().default('video/mp4'),
    sizeBytes: integer('size_bytes').notNull().default(0),
    durationSeconds: real('duration_seconds').notNull(),
    width: integer('width').notNull().default(1080),
    height: integer('height').notNull().default(1920),
    privacy: videoPrivacyEnum('privacy').notNull().default('public'),
    allowComments: boolean('allow_comments').notNull().default(true),
    isHidden: boolean('is_hidden').notNull().default(false),
    viewsCount: integer('views_count').notNull().default(0),
    likesCount: integer('likes_count').notNull().default(0),
    commentsCount: integer('comments_count').notNull().default(0),
    bookmarksCount: integer('bookmarks_count').notNull().default(0),
    sharesCount: integer('shares_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('videos_cursor_idx').on(table.createdAt.desc(), table.id.desc()),
    index('videos_author_cursor_idx').on(table.authorId, table.createdAt.desc(), table.id.desc()),
    index('videos_privacy_cursor_idx').on(
      table.privacy,
      table.isHidden,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('videos_sound_cursor_idx').on(table.soundId, table.createdAt.desc(), table.id.desc()),
    index('videos_ranking_idx').on(
      table.privacy,
      table.isHidden,
      table.likesCount.desc(),
      table.viewsCount.desc(),
      table.createdAt.desc(),
    ),
    check('videos_duration_bounds_chk', sql`${table.durationSeconds} > 0 AND ${table.durationSeconds} <= 60`),
  ],
);

export const uploadTickets = pgTable(
  'upload_tickets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: uploadKindEnum('kind').notNull(),
    storageKey: varchar('storage_key', { length: 255 }).notNull(),
    provider: varchar('provider', { length: 32 }).notNull(),
    mimeType: varchar('mime_type', { length: 64 }).notNull(),
    maxBytes: integer('max_bytes').notNull(),
    durationSeconds: real('duration_seconds'),
    status: uploadTicketStatusEnum('status').notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('upload_tickets_storage_key_uq').on(table.storageKey),
    index('upload_tickets_user_status_idx').on(table.userId, table.status, table.expiresAt),
  ],
);

export const follows = pgTable(
  'follows',
  {
    followerId: uuid('follower_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    followingId: uuid('following_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'follows_pk', columns: [table.followerId, table.followingId] }),
    index('follows_following_idx').on(table.followingId, table.createdAt.desc()),
    check('follows_no_self_chk', sql`${table.followerId} <> ${table.followingId}`),
  ],
);

export const videoLikes = pgTable(
  'video_likes',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    videoId: uuid('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'video_likes_pk', columns: [table.userId, table.videoId] }),
    index('video_likes_video_idx').on(table.videoId),
    index('video_likes_user_cursor_idx').on(table.userId, table.createdAt.desc()),
  ],
);

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    videoId: uuid('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id'),
    content: varchar('content', { length: 500 }).notNull(),
    likesCount: integer('likes_count').notNull().default(0),
    repliesCount: integer('replies_count').notNull().default(0),
    isHidden: boolean('is_hidden').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('comments_video_parent_created_idx').on(
      table.videoId,
      table.parentId,
      table.createdAt.desc(),
    ),
    index('comments_author_idx').on(table.authorId),
  ],
);

export const commentLikes = pgTable(
  'comment_likes',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    commentId: uuid('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'comment_likes_pk', columns: [table.userId, table.commentId] }),
    index('comment_likes_comment_idx').on(table.commentId),
  ],
);

export const bookmarks = pgTable(
  'bookmarks',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    videoId: uuid('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'bookmarks_pk', columns: [table.userId, table.videoId] }),
    index('bookmarks_user_cursor_idx').on(table.userId, table.createdAt.desc()),
    index('bookmarks_video_idx').on(table.videoId),
  ],
);

export const hashtags = pgTable(
  'hashtags',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tag: varchar('tag', { length: 50 }).notNull(),
    videosCount: integer('videos_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('hashtags_tag_uq').on(table.tag),
    index('hashtags_videos_count_idx').on(table.videosCount.desc(), table.tag.asc()),
  ],
);

export const videoHashtags = pgTable(
  'video_hashtags',
  {
    videoId: uuid('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    hashtagId: uuid('hashtag_id')
      .notNull()
      .references(() => hashtags.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'video_hashtags_pk', columns: [table.videoId, table.hashtagId] }),
    index('video_hashtags_hashtag_idx').on(table.hashtagId, table.createdAt.desc()),
  ],
);

export const videoViews = pgTable(
  'video_views',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    videoId: uuid('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    viewerKey: varchar('viewer_key', { length: 128 }).notNull(),
    bucketStart: timestamp('bucket_start', { withTimezone: true }).notNull(),
    watchSeconds: real('watch_seconds').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('video_views_dedupe_uq').on(table.videoId, table.viewerKey, table.bucketStart),
    index('video_views_video_idx').on(table.videoId),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: notificationTypeEnum('type').notNull(),
    videoId: uuid('video_id').references(() => videos.id, { onDelete: 'cascade' }),
    commentId: uuid('comment_id').references(() => comments.id, { onDelete: 'cascade' }),
    previewText: varchar('preview_text', { length: 160 }),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('notifications_recipient_cursor_idx').on(
      table.recipientId,
      table.isRead,
      table.createdAt.desc(),
    ),
    index('notifications_actor_idx').on(table.actorId),
  ],
);

export const blocks = pgTable(
  'blocks',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'blocks_pk', columns: [table.blockerId, table.blockedId] }),
    index('blocks_blocked_idx').on(table.blockedId),
    check('blocks_no_self_chk', sql`${table.blockerId} <> ${table.blockedId}`),
  ],
);

export const reports = pgTable(
  'reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reporterId: uuid('reporter_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetType: reportTargetTypeEnum('target_type').notNull(),
    targetVideoId: uuid('target_video_id').references(() => videos.id, { onDelete: 'set null' }),
    targetCommentId: uuid('target_comment_id').references(() => comments.id, {
      onDelete: 'set null',
    }),
    targetUserId: uuid('target_user_id').references(() => users.id, { onDelete: 'set null' }),
    reason: varchar('reason', { length: 64 }).notNull(),
    details: varchar('details', { length: 500 }).notNull().default(''),
    status: reportStatusEnum('status').notNull().default('pending'),
    reviewedById: uuid('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
    resolutionNote: varchar('resolution_note', { length: 300 }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('reports_status_created_idx').on(table.status, table.createdAt.desc()),
    index('reports_reporter_idx').on(table.reporterId),
  ],
);

export const rateLimits = pgTable(
  'rate_limits',
  {
    key: varchar('key', { length: 180 }).notNull(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    hits: integer('hits').notNull().default(1),
  },
  (table) => [
    primaryKey({ name: 'rate_limits_pk', columns: [table.key, table.windowStart] }),
    index('rate_limits_window_idx').on(table.windowStart),
  ],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Video = typeof videos.$inferSelect;
export type Sound = typeof sounds.$inferSelect;
export type Comment = typeof comments.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Report = typeof reports.$inferSelect;
