/**
 * Optional settings of a single API call
 *
 * @export
 * @interface P24RequestOptions
 */
export interface P24RequestOptions {
    /**
     * Time in milliseconds after which the call is aborted and a P24Error is thrown.
     * No timeout when omitted.
     *
     * @type {number}
     * @memberof P24RequestOptions
     */
    timeout?: number
    /**
     * Signal that aborts the call
     *
     * @type {AbortSignal}
     * @memberof P24RequestOptions
     */
    signal?: AbortSignal
}
