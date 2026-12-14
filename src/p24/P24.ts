import {isIP} from 'net';
import Axios, {AxiosInstance, AxiosRequestConfig} from 'axios';
import {P24Error} from '../errors';
import {P24Options} from './P24Options';
import {P24RequestOptions} from './P24RequestOptions';
import {blockList} from './ips';
import {ErrorResponse, SuccessResponse} from '../responses';
import {BaseParameters} from './BaseParameters';
import {calculateSHA384} from '../utils/hash';
import {Order, OrderCreatedData, Transaction} from '../orders';
import {
    EndpointCharge,
    EndpointRefund,
    EndpointTestAccess,
    EndpointTransactionRegister,
    EndpointTransactionRequest,
    EndpointTransactionStatus,
    EndpointTransactionVerify,
    ProductionUrl,
    SandboxUrl
} from './endpoints';
import {CardNotificationRequest, NotificationRequest, Verification, VerificationData} from '../verify';
import {RefundRequest, RefundResult} from '../refund';
import {GetTransactionData} from "../orders/GetTransaction";
import {ChargeCardRequest, ChargeCardResult} from "../chargeCard";

/**
 * Represents a P24 payment system
 *
 * @export
 * @class P24
 */
export class P24 {
    private client: AxiosInstance;
    private readonly baseUrl: string;
    private options: P24Options;
    private readonly baseParameters: BaseParameters;

    private isValidP24Options(options: any): options is P24Options {
        return typeof options === 'object' &&
            'merchantId' in options &&
            typeof options.merchantId === 'number' &&
            'posId' in options &&
            typeof options.posId === 'number' &&
            'crcKey' in options &&
            typeof options.crcKey === 'string' &&
            'apiKey' in options &&
            typeof options.apiKey === 'string' &&
            'sandbox' in options &&
            typeof options.sandbox === 'boolean';
    }

    /**
     * Creates an instance of Przelewy24.
     * @param {P24Options} [options={ sandbox: false }] - all necessary options
     * @memberof P24
     */
    constructor(
        options: P24Options = {sandbox: false, merchantId: 0, posId: 0, crcKey: '', apiKey: ''},
    ) {
        if (!this.isValidP24Options(options)) {
            throw new P24Error('Invalid P24Options provided', -1);
        }
        this.options = options
        if (!this.options.posId) this.options.posId = this.options.merchantId;

        this.baseUrl = this.options.sandbox ? SandboxUrl : ProductionUrl;

        this.baseParameters = {
            merchantId: this.options.merchantId,
            posId: this.options.posId
        };

        this.client = Axios.create({
            baseURL: `${this.baseUrl}/api/v1`,
            auth: {
                username: this.options.posId.toString(),
                password: this.options.apiKey
            }
        });

        if (this.options.debug) {
            this.client.interceptors.request.use(req => {
                console.log('[P24 DEBUG] Request:', `${req.baseURL}${req.url}\n`, req.data);
                return req;
            });
            this.client.interceptors.response.use(res => {
                console.log('[P24 DEBUG] Response:', res.data);
                return res;
            });
        }
    }

    /**
     * Axios settings of one call. Without options the call waits as long as the connection lives,
     * as it always did.
     */
    private requestConfig(requestOptions?: P24RequestOptions): AxiosRequestConfig | undefined {
        if (!requestOptions) return undefined
        const config: AxiosRequestConfig = {}
        if (typeof requestOptions.timeout === 'number' && requestOptions.timeout > 0) config.timeout = requestOptions.timeout
        if (requestOptions.signal) config.signal = requestOptions.signal
        return config
    }

    /**
     * Test access to the service
     *
     * @returns {Promise<boolean>}
     * @throws {P24Error}
     * @memberof P24
     */
    public async testAccess(requestOptions?: P24RequestOptions): Promise<boolean> {
        try {
            const {data} = await this.client.get(EndpointTestAccess, this.requestConfig(requestOptions))
            const res = <SuccessResponse<boolean>>data
            return res.data
        } catch (error: any) {
            if (error.response && error.response.data) {
                const resp = <ErrorResponse<string>>error.response.data
                throw new P24Error(resp.error, resp.code)
            }
            throw new P24Error(`Unknown Error ${error}`, -1)
        }
    }

    /**
     * Creates a transaction
     *
     * @param {Order} order - order to be created
     * @param {P24RequestOptions} [requestOptions] - optional timeout / abort signal for this call
     * @returns {Promise<Transaction>}
     * @throws {P24Error}
     * @memberof P24
     */
    public async createTransaction(order: Order, requestOptions?: P24RequestOptions): Promise<Transaction> {
        try {
            const hashData = {
                sessionId: order.sessionId,
                merchantId: this.options.merchantId,
                amount: order.amount,
                currency: order.currency,
                crc: this.options.crcKey
            }

            const sign = calculateSHA384(JSON.stringify(hashData))

            const orderData = {
                ...this.baseParameters,
                ...order,
                sign,
            }

            const {data} = await this.client.post(EndpointTransactionRegister, orderData, this.requestConfig(requestOptions))
            const response = <SuccessResponse<OrderCreatedData>>data
            return {
                token: response.data.token,
                link: `${this.baseUrl}${EndpointTransactionRequest}/${response.data.token}`
            }
        } catch (error: any) {
            if (error.response && error.response.data) {
                const resp = <ErrorResponse<string>>error.response.data
                throw new P24Error(resp.error, resp.code)
            }
            throw new P24Error(`Unknown Error ${error}`, -1)
        }
    }


    /**
     * Verify transaction
     *
     * @param {Verification} verification - verification request
     * @param {P24RequestOptions} [requestOptions] - optional timeout / abort signal for this call
     * @returns {Promise<boolean>}
     * @throws {P24Error}
     * @memberof P24
     */
    public async verifyTransaction(verification: Verification, requestOptions?: P24RequestOptions): Promise<boolean> {
        try {
            const hashData = {
                sessionId: verification.sessionId,
                orderId: verification.orderId,
                amount: verification.amount,
                currency: verification.currency,
                crc: this.options.crcKey
            }

            const sign = calculateSHA384(JSON.stringify(hashData))

            const verificationData = {
                ...this.baseParameters,
                ...verification,
                sign
            }

            const {data} = await this.client.put(EndpointTransactionVerify, verificationData, this.requestConfig(requestOptions))
            const result = <SuccessResponse<VerificationData>>data
            return result.data.status === 'success'
        } catch (error: any) {
            if (error.response && error.response.data) {
                const resp = <ErrorResponse<string>>error.response.data
                throw new P24Error(resp.error, resp.code)
            }
            throw new P24Error(`Unknown Error ${error}`, -1)
        }
    }


    /**
     * Get information about the transaction
     *
     * @param {sessionId} sessionId of transaction
     * @param {P24RequestOptions} [requestOptions] - optional timeout / abort signal for this call
     * @returns {Promise<GetTransactionData>}
     * @throws {P24Error}
     * @memberof P24
     */
    public async getTransaction(sessionId: string, requestOptions?: P24RequestOptions): Promise<GetTransactionData> {
        try {
            const {data} = await this.client.get(EndpointTransactionStatus + `/${sessionId}`, this.requestConfig(requestOptions))
            const result = <SuccessResponse<GetTransactionData>>data
            return result.data
        } catch (error: any) {
            if (error.response && error.response.data) {
                const resp = <ErrorResponse<string>>error.response.data
                throw new P24Error(resp.error, resp.code)
            }
            throw new P24Error(`Unknown Error ${error}`, -1)
        }
    }

    /**
     * Verify transaction notification with CRC Key. Doesn't work with card/BLIK notifications - use appropriate methods
     *
     * @param {NotificationRequest} notificationRequest
     * @returns {boolean}
     * @memberof P24
     */
    public verifyNotification(notificationRequest: NotificationRequest): boolean {
        const notificationHash = {
            ...notificationRequest,
            sign: undefined,
            crc: this.options.crcKey
        }
        return calculateSHA384(JSON.stringify(notificationHash)) === notificationRequest.sign
    }

    /**
     *  Verify card notification with CRC Key. Doesn't work with BLIK notifications - use the appropriate method
     *
     *  @param {CardNotificationRequest} notificationRequest
     *  @returns {boolean}
     *  @memberof P24
     */
    public verifyCardNotification(notificationRequest: CardNotificationRequest): boolean {
        const notificationHash = {
            ...notificationRequest,
            sign: undefined,
            cardType: undefined,
            crc: this.options.crcKey
        }
        return calculateSHA384(JSON.stringify(notificationHash)) === notificationRequest.sign
    }

    /**
     * Handle refund
     *
     * @param {RefundRequest} refundRequest
     * @param {P24RequestOptions} [requestOptions] - optional timeout / abort signal for this call
     * @returns {Promise<RefundResult[]>}
     * @memberof P24
     */
    public async refund(refundRequest: RefundRequest, requestOptions?: P24RequestOptions): Promise<RefundResult[]> {
        try {
            const {data} = await this.client.post(EndpointRefund, refundRequest, this.requestConfig(requestOptions))
            const resp = <SuccessResponse<RefundResult[]>>data
            return resp.data
        } catch (error: any) {
            if (error.response && error.response.data) {
                if (error.response.data.code === 409) {
                    const resp = <ErrorResponse<RefundResult[]>>error.response.data
                    throw new P24Error('Refund Conflict', resp.code, resp.error)
                }
                const resp = <ErrorResponse<string>>error.response.data
                throw new P24Error(resp.error, resp.code)
            }
            throw new P24Error(`Unknown Error ${error}`, -1)
        }
    }

    /**
     * Charge card using order token
     *
     * @param {ChargeCardRequest} chargeCardRequest
     * @param {P24RequestOptions} [requestOptions] - optional timeout / abort signal for this call
     * @returns {Promise<ChargeCardResult>}
     * @memberof P24
     */
    public async chargeCard(chargeCardRequest: ChargeCardRequest, requestOptions?: P24RequestOptions): Promise<ChargeCardResult> {
        try {
            const {data} = await this.client.post(EndpointCharge, chargeCardRequest, this.requestConfig(requestOptions))
            const resp = <SuccessResponse<ChargeCardResult>>data
            return resp.data
        } catch (error: any) {
            if (error.response && error.response.data) {
                const resp = <ErrorResponse<string>>error.response.data
                throw new P24Error(resp.error, resp.code)
            }
            throw new P24Error(`Unknown Error ${error}`, -1)
        }
    }

    /**
     * Validates IP with P24 backends
     *
     * @static
     * @param {string} ip - IP Address
     * @returns {boolean} - true on validated ip
     * @memberof P24
     */
    public static isIpValid(ip: string): boolean {
        if (typeof ip !== 'string') {
            return false;
        }
        const ipType = isIP(ip);
        if (ipType === 0) return false;
        return blockList.check(ip, ipType === 6 ? 'ipv6' : 'ipv4');
    }
}
