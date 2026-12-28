export const columns: Record<string, string[]> = {
  profiles: ['id', 'legacy_id', 'nickname', 'avatar_path', 'contributor', 'policy_accepted', 'policy_version', 'created_at'],
  member_private: ['user_id', 'marketing_email', 'marketing_sms', 'comment_notifications'],
  institutions: ['id', 'name', 'city', 'district', 'tags'],
  reviews: [
    'id',
    'legacy_id',
    'kind',
    'institution_id',
    'author_id',
    'ratings',
    'score',
    'summary',
    'pros',
    'cons',
    'tags',
    'details',
    'status',
    'moderation_reason',
    'created_at',
    'updated_at',
  ],
  careers: ['id', 'user_id', 'review_id', 'institution_id', 'start_date', 'end_date', 'role'],
  posts: [
    'id',
    'legacy_id',
    'legacy_entity',
    'author_id',
    'category',
    'topic',
    'title',
    'body',
    'attachments',
    'status',
    'moderation_reason',
    'featured',
    'accepted_comment_id',
    'created_at',
    'updated_at',
  ],
  comments: ['id', 'legacy_id', 'post_id', 'author_id', 'parent_id', 'body', 'status', 'moderation_reason', 'created_at', 'updated_at'],
  likes: ['user_id', 'target_type', 'target_id', 'reaction', 'created_at'],
  points: ['user_id', 'event_key', 'amount', 'reason', 'created_at'],
  reports: ['id', 'reporter_id', 'target_type', 'target_id', 'reason', 'status', 'resolution', 'created_at'],
  subscriptions: ['id', 'email', 'confirmed_at', 'cancelled_at', 'created_at'],
  import_records: ['entity', 'legacy_id', 'new_id', 'checksum'],
};

export const primaryKeys: Record<string, string[]> = Object.fromEntries(
  Object.keys(columns).map(k => [
    k,
    k === 'member_private'
      ? ['user_id']
      : k === 'likes'
        ? ['user_id', 'target_type', 'target_id']
        : k === 'points'
          ? ['user_id', 'event_key']
          : k === 'import_records'
            ? ['entity', 'legacy_id']
            : ['id'],
  ]),
);
