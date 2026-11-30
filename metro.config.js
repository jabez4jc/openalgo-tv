// `~/x` is the app's src/x.
const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const root = __dirname
const appSrc = path.join(root, 'src')

const config = getDefaultConfig(root)

const upstream = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = upstream ?? context.resolveRequest
  if (moduleName.startsWith('~/')) {
    return resolve(context, path.join(appSrc, moduleName.slice(2)), platform)
  }
  return resolve(context, moduleName, platform)
}

module.exports = config
