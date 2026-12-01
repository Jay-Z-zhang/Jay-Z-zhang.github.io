import type { Metadata, Site, Socials } from "@types";

export const SITE: Site = {
  TITLE: "Jayz Zhang",
  DESCRIPTION: "做增长产品，也做小工具。这里放文章、作品，探索 AI 边界。",
  NUM_POSTS_ON_HOMEPAGE: 5,
  NUM_PROJECTS_ON_HOMEPAGE: 5,
};

export const HOME: Metadata = {
  TITLE: "首页",
  DESCRIPTION: "我是 Jayz Zhang，做增长产品，也做小工具。这里放文章、作品，探索 AI 边界。",
};

export const BLOG: Metadata = {
  TITLE: "文章",
  DESCRIPTION: "增长、产品思考，以及探索 AI 边界的实践。",
};

export const PROJECTS: Metadata = {
  TITLE: "作品",
  DESCRIPTION: "我做过的产品，和能直接打开的小工具。",
};

export const SOCIALS: Socials = [
  {
    NAME: "GitHub",
    HREF: "https://github.com/Jay-Z-zhang",
  },
  {
    NAME: "Website",
    HREF: "https://www.jayzzhang.online",
  },
];
