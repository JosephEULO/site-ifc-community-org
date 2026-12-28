-- Let inbox and unread-count queries seek to a conversation and its unread time range.
create index if not exists direct_messages_conversation_created_at
  on direct_messages (conversation_id, created_at);
