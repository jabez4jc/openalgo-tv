const { withMainApplication } = require('expo/config-plugins')
const { applyKeyDownEvents } = require('./keyDownEvents')

module.exports = function withKeyDownEvents(config) {
  return withMainApplication(config, (c) => {
    c.modResults.contents = applyKeyDownEvents(c.modResults.contents, c.modResults.language)
    return c
  })
}
