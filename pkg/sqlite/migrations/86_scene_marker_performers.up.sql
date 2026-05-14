CREATE TABLE `scene_markers_performers` (
  `scene_marker_id` integer NOT NULL,
  `performer_id`    integer NOT NULL,
  foreign key(`scene_marker_id`) references `scene_markers`(`id`) on delete CASCADE,
  foreign key(`performer_id`)    references `performers`(`id`) on delete CASCADE,
  PRIMARY KEY (`scene_marker_id`, `performer_id`)
);
CREATE INDEX `index_scene_markers_performers_on_performer_id`
  on `scene_markers_performers` (`performer_id`);
