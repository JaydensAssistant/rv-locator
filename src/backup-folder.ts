/**
 * A folder of copies: Backup, Backups, .trash, or one of those with a date or a
 * number after it, such as "backup 2026-12-28". Any level of the path counts. A
 * name with another word in it, such as "Backup territory", is an ordinary folder.
 */
const BACKUP_FOLDER = /^[^\p{L}\p{N}]*(?:back[ _-]?ups?|trash)[^\p{L}]*$/iu;

export function isBackupFolder(folder: string): boolean {
	return folder.split('/').some((part) => BACKUP_FOLDER.test(part));
}

/** For a file's path. The file's own name does not count. */
export function isBackupPath(path: string): boolean {
	const end = path.lastIndexOf('/');
	return end > 0 && isBackupFolder(path.slice(0, end));
}
