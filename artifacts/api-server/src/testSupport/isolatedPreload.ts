import { guardTestPool } from "./isolatedTestDatabase.js";
import { pool } from "@workspace/db";

guardTestPool(pool);
if (process.argv[1]?.endsWith("/cafeRestaurantMenu.test.ts")) {
  await import("./isolatedMenuStorage.js");
}
