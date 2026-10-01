# Retiring uploaded business logo and cover images

The business logo and cover-image fields are being removed. Google Places photos (`placeImageUrl` and public `headerImageUrl`) and generic/social-media uploads remain active.

## Safe rollout order

The existing database columns must be cleaned before the managed schema diff drops them. This cleanup deletes storage objects, so it is not part of normal publish automation and must not be run by application startup.

1. Confirm the target database still has `businesses.logo_url` and `businesses.cover_image_url`, and that the target environment has its matching `PRIVATE_OBJECT_DIR`.
2. Run a read-only preview in the same approved environment that will run the cleanup:

   ```sh
   pnpm --filter @workspace/api-server run cleanup:business-images
   ```

   The script prints counts and recognized private upload paths only. It recognizes only `/objects/uploads/<UUID>` paths and the corresponding known storage routes or exact private-bucket URLs. It skips unknown URLs, missing objects, any path found in another public-schema text, JSON, or array column, and any path with an unexpired upload record.
3. Review the preview. Schedule apply during a maintenance window or pause social-media publishing and new uploads so another feature cannot start referencing a candidate object between the final reference check and deletion.
4. To remove eligible objects and clear both legacy columns, run the explicit apply command only after approval:

   ```sh
   pnpm --filter @workspace/api-server run cleanup:business-images -- --apply --confirm-business-image-cleanup
   ```

   The script deletes only eligible object files, then sets both legacy columns to `NULL` for all businesses. If an object deletion fails, it stops before clearing the columns; rerun the dry run and resolve the failure before continuing. Unknown URLs are cleared from the business rows but their unknown objects are not deleted. `object_uploads` rows are never deleted.
5. Once the cleanup succeeds, review the managed schema diff and publish the removal of only `logo_url` and `cover_image_url` through the approved database rollout flow. If a publish would drop the columns before the cleanup can run, publish the cleanup utility in a separate first stage while the columns remain, run it, then publish the schema removal.
6. Do not run `drizzle-kit push --force`, use a full forced schema push, or add startup DDL for this change. The normal `@workspace/db` push command is for development only; production changes go through the reviewed Publish flow.

The cleanup command has no effect without both explicit apply flags. It requires the legacy columns to still exist and is safe to rerun after an interrupted object deletion.

## Preserved behavior

- Google Places lookup, photo details, photo thumbnails, `placeImageUrl`, public `headerImageUrl`, and the Places photo proxy remain in service.
- Authenticated upload/finalize routes, ACL checks, object tracking, public-asset delivery, and social-media photo/video uploads remain unchanged.