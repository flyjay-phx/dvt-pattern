// DB 연결: DATABASE_URL이 있으면 Supabase(Postgres), 없으면 개발·테스트용 메모리 DB(pg-mem).
// 배포(NODE_ENV=production)에서 DATABASE_URL이 없으면 기록이 사라지므로 아예 시작하지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = fs.readFileSync(path.join(here, '..', 'db', 'schema.sql'), 'utf8');

export async function createMemoryPool() {
  const { newDb, DataType } = await import('pg-mem');
  const mem = newDb();
  mem.public.registerFunction({ name: 'char_length', args: [DataType.text], returns: DataType.integer, implementation: (s) => [...s].length });
  mem.public.none(SCHEMA.replace(/create index[^;]*;/gi, ''));
  const { Pool } = mem.adapters.createPg();
  return new Pool();
}

export async function createPool() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    if (process.env.NODE_ENV === 'production') throw new Error('DATABASE_URL이 없습니다. 배포 환경변수에 Supabase 연결 주소를 넣어 주세요.');
    return { pool: await createMemoryPool(), mode: 'memory' };
  }
  const pg = (await import('pg')).default;
  const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 5 });
  pool.on('error', (e) => console.error('DB 연결 오류:', e.message));
  // DB가 잠시 멈춰 있어도(예: Supabase 무료 프로젝트 일시정지) 서버는 띄운다.
  // 비행 화면·날씨·멀티는 동작하고, 기록 API만 오류를 돌려준다. 표 준비는 1분마다 다시 시도한다.
  const ensureSchema = async () => {
    try {
      await pool.query(SCHEMA);
      return true;
    } catch (e) {
      console.error('DB 준비 실패, 1분 뒤 다시 시도합니다:', e.message);
      setTimeout(ensureSchema, 60_000).unref();
      return false;
    }
  };
  await ensureSchema();
  return { pool, mode: 'postgres' };
}
