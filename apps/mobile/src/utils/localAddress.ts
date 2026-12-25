/**
 * @file localAddress.ts
 * @description Whether a server address may be used in plain HTTP (ISS-021). The rule is in
 *   `@musonic/core`, shared with the web player.
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */
export {isAllowedServerUrl, isLocalAddress, isLocalHost} from '@musonic/core/address';
