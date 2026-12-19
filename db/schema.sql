-- The app creates these tables by itself on first use (src/lib/store.ts), so running this is optional.
-- To create them by hand: phpMyAdmin -> SQL tab -> paste -> Go, or: mysql -h HOST -u USER -p DBNAME < db/schema.sql
-- Works on MySQL 5.7.8+ / 8.x, MariaDB 10.2+ and MySQL-compatible clouds (TiDB Cloud, Aiven, AWS RDS).

CREATE TABLE IF NOT EXISTS clients (
  id          CHAR(36)      NOT NULL PRIMARY KEY,
  name        VARCHAR(200)  NOT NULL,
  website     VARCHAR(500)  NOT NULL DEFAULT '',
  share_token VARCHAR(100)  NOT NULL,
  logo_url    VARCHAR(1000) NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY clients_share_token (share_token)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reports (
  client_id   CHAR(36)     NOT NULL,
  month       CHAR(7)      NOT NULL,          -- YYYY-MM
  status      ENUM('draft','published') NOT NULL DEFAULT 'draft',
  uploaded_at DATETIME(3)  NOT NULL,          -- UTC
  file_name   VARCHAR(255) NULL,
  warnings    INT          NOT NULL DEFAULT 0,
  data        LONGTEXT     NOT NULL,          -- the parsed report as JSON
  PRIMARY KEY (client_id, month),
  KEY reports_client_status (client_id, status),
  CONSTRAINT reports_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Screenshots (from the Excel file) and PDF reports, stored in 2 MB pieces
CREATE TABLE IF NOT EXISTS report_assets (
  id          CHAR(36)     NOT NULL PRIMARY KEY,
  client_id   CHAR(36)     NOT NULL,
  month       CHAR(7)      NOT NULL,
  kind        VARCHAR(10)  NOT NULL,          -- image | pdf
  source      VARCHAR(10)  NOT NULL,          -- gsc | ga | clarity | other | pdf
  title       VARCHAR(200) NOT NULL DEFAULT '',
  mime        VARCHAR(60)  NOT NULL,
  size        INT          NOT NULL DEFAULT 0,
  sort        INT          NOT NULL DEFAULT 0,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY report_assets_month (client_id, month),
  CONSTRAINT report_assets_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS asset_chunks (
  asset_id CHAR(36)  NOT NULL,
  idx      INT       NOT NULL,
  data     LONGBLOB  NOT NULL,                -- 2 MB pieces (keeps every row small)
  PRIMARY KEY (asset_id, idx),
  CONSTRAINT asset_chunks_asset FOREIGN KEY (asset_id) REFERENCES report_assets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS upload_chunks (
  upload_id  CHAR(36)  NOT NULL,
  idx        INT       NOT NULL,
  data       LONGBLOB  NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (upload_id, idx)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
