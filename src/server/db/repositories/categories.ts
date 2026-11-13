import type { CategoryDto } from '../../../shared/schemas/movements';
import type { Database } from '../connection';

export function listCategories(db: Database): CategoryDto[] {
  return db
    .prepare('SELECT id, name, direction FROM categories WHERE archived_at IS NULL ORDER BY name COLLATE NOCASE')
    .all() as unknown as CategoryDto[];
}

export function categoryExists(db: Database, id: string): boolean {
  return db.prepare('SELECT 1 FROM categories WHERE id = ? AND archived_at IS NULL').get(id) !== undefined;
}

export function insertCategory(db: Database, category: CategoryDto): void {
  db.prepare('INSERT INTO categories (id, name, direction) VALUES (?, ?, ?)').run(category.id, category.name, category.direction);
}
