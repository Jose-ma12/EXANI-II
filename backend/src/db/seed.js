import bcrypt from 'bcryptjs';
import { pool, closePool } from './pool.js';
import { migrate } from './migrate.js';
import { env } from '../config/env.js';
import { CATALOG_AREAS, PASSAGES, SEED_QUESTIONS } from './seedData.js';

async function upsertUser(client, { email, password, fullName, role }) {
  const hash = await bcrypt.hash(password, 10);
  const res = await client.query(
    INSERT INTO users (email, password_hash, full_name, role)
     VALUES (,,,)
     ON CONFLICT (email) DO UPDATE SET full_name=EXCLUDED.full_name, role=EXCLUDED.role, is_active=TRUE
     RETURNING id, (xmax = 0) as inserted,
    [email.toLowerCase(), hash, fullName, role]
  );
  return res.rows[0];
}

export async function seed() {
  await migrate();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Catalog (idempotent)
    for (const [i, area] of CATALOG_AREAS.entries()) {
      await client.query(
        INSERT INTO areas (slug,name,kind,is_module,is_general,is_standalone,is_diagnostic,question_quota,description,sort_order)
         VALUES (,,,,,,,,,)
         ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, kind=EXCLUDED.kind, is_module=EXCLUDED.is_module,
           is_general=EXCLUDED.is_general, is_standalone=EXCLUDED.is_standalone, is_diagnostic=EXCLUDED.is_diagnostic,
           question_quota=EXCLUDED.question_quota, description=EXCLUDED.description, sort_order=EXCLUDED.sort_order,
        [area.slug, area.name, area.kind, area.isModule, !!area.isGeneral, !!area.isStandalone, !!area.isDiagnostic, area.questionQuota, area.description || '', i + 1]
      );
      const areaRow = await client.query('SELECT id FROM areas WHERE slug=', [area.slug]);
      const areaId = areaRow.rows[0].id;
      for (const [j, sub] of (area.subareas || []).entries()) {
        await client.query(
          INSERT INTO subareas (area_id,slug,name,question_quota,sort_order)
           VALUES (,,,,)
           ON CONFLICT (area_id,slug) DO UPDATE SET name=EXCLUDED.name, question_quota=EXCLUDED.question_quota, sort_order=EXCLUDED.sort_order,
          [areaId, sub.slug, sub.name, sub.questionQuota, j + 1]
        );
      }
    }

    // Passages
    for (const p of PASSAGES) {
      const area = await client.query('SELECT id FROM areas WHERE slug=', [p.areaSlug]);
      if (!area.rows[0]) throw new Error(Seed passage area not found: );
      await client.query(
        INSERT INTO passages (slug,title,text,area_id) VALUES (,,,)
         ON CONFLICT (slug) DO UPDATE SET title=EXCLUDED.title, text=EXCLUDED.text, area_id=EXCLUDED.area_id,
        [p.slug, p.title || null, p.text, area.rows[0].id]
      );
    }

    // Users (idempotent, passwords from env)
    const admin = await upsertUser(client, { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD, fullName: 'Administrador local', role: 'admin' });
    await upsertUser(client, { email: env.STUDENT_EMAIL, password: env.STUDENT_PASSWORD, fullName: 'Alumno de prueba', role: 'student' });

    // Questions + options
    let qInserted = 0;
    let qUpdated = 0;
    for (const q of SEED_QUESTIONS) {
      const area = await client.query('SELECT id FROM areas WHERE slug=', [q.areaSlug]);
      const sub = await client.query('SELECT id FROM subareas WHERE area_id= AND slug=', [area.rows[0]?.id, q.subareaSlug]);
      if (!area.rows[0] || !sub.rows[0]) throw new Error(Seed question ref missing:  (/));
      let passageId = null;
      if (q.passageSlug) {
        const p = await client.query('SELECT id FROM passages WHERE slug=', [q.passageSlug]);
        passageId = p.rows[0]?.id ?? null;
      }
      const existing = await client.query('SELECT id FROM questions WHERE external_code=', [q.externalCode]);
      let questionId;
      if (existing.rows[0]) {
        questionId = existing.rows[0].id;
        await client.query(
          UPDATE questions SET area_id=,subarea_id=,topic=,passage_id=,prompt=,image_url=,difficulty=,status='active',updated_at=NOW()
           WHERE id=,
          [area.rows[0].id, sub.rows[0].id, q.topic || '', passageId, q.prompt, q.imageUrl || null, q.difficulty || 'medium', questionId]
        );
        qUpdated++;
      } else {
        const ins = await client.query(
          INSERT INTO questions (external_code,area_id,subarea_id,topic,passage_id,prompt,image_url,difficulty,status,created_by)
           VALUES (,,,,,,,,'active',) RETURNING id,
          [q.externalCode, area.rows[0].id, sub.rows[0].id, q.topic || '', passageId, q.prompt, q.imageUrl || null, q.difficulty || 'medium', admin.id]
        );
        questionId = ins.rows[0].id;
        qInserted++;
      }
      for (const opt of q.options) {
        await client.query(
          INSERT INTO question_options (question_id,label,text,is_correct,explanation)
           VALUES (,,,,)
           ON CONFLICT (question_id,label) DO UPDATE SET text=EXCLUDED.text, is_correct=EXCLUDED.is_correct, explanation=EXCLUDED.explanation,
          [questionId, opt.label, opt.text, !!opt.isCorrect, opt.explanation || '']
        );
      }
      // remove stale labels if any (defensive)
      await client.query(DELETE FROM question_options WHERE question_id= AND label NOT IN ('A','B','C'), [questionId]);
    }

    await client.query('COMMIT');
    const areaCount = (await client.query('SELECT COUNT(*)::int AS c FROM areas')).rows[0].c;
    const subCount = (await client.query('SELECT COUNT(*)::int AS c FROM subareas')).rows[0].c;
    const qCount = (await client.query('SELECT COUNT(*)::int AS c FROM questions')).rows[0].c;
    console.log([seed] listo:  áreas,  subáreas,  preguntas ( nuevas,  actualizadas).);
    console.log([seed] admin:  / student: );
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
import { fileURLToPath as _f } from 'node:url';
import path from 'node:path';
// fix isMain check (use same import)
if (process.argv[1] && path.resolve(process.argv[1]) === _f(import.meta.url)) {
  seed().catch((err) => { console.error('[seed] failed', err); process.exitCode = 1; }).finally(() => closePool());
}
