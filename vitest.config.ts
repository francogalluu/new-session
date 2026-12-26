import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import vite from './vite.config';
/** Same as the game's Vite config; agent worktrees under .claude/ hold stale copies of the tests, so they are left out. */
export default mergeConfig(vite, defineConfig({ test: { exclude: [...configDefaults.exclude, '.claude/**'] } }));
