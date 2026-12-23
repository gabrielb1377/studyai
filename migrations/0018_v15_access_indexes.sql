-- Busca por intervalo de datas dentro de uma sala e limpeza dos links vencidos.
CREATE INDEX IF NOT EXISTS room_checkins_room_day ON room_checkins (room_id, day) INCLUDE (user_id);
CREATE INDEX IF NOT EXISTS share_links_expiry ON share_links (expires_at);
