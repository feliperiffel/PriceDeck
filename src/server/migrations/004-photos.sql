-- Product photos taken by a person. Products point to them with image_url = 'api/photos/<id>'.
CREATE TABLE photos (
  id          TEXT PRIMARY KEY,
  data        BLOB NOT NULL,                   -- JPEG, already reduced by the browser
  created_by  TEXT NOT NULL REFERENCES users (id),
  created_at  TEXT NOT NULL
);
