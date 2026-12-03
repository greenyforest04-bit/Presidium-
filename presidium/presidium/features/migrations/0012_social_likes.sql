CREATE TABLE social_likes (
 post_id TEXT NOT NULL REFERENCES social_posts(id),
 user_id TEXT NOT NULL REFERENCES users(id),
 created_at INTEGER NOT NULL,
 PRIMARY KEY(post_id,user_id)
);
CREATE INDEX social_likes_post ON social_likes(post_id);
