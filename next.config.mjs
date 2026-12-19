/** @type {import('next').NextConfig} */
const nextConfig = {
  basePath: process.env.BASEPATH,

  // Without this, Next.js can take a lockfile in a parent folder to mean
  // that folder is the project's root.
  turbopack: { root: import.meta.dirname }
}

export default nextConfig
