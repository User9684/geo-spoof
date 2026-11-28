// client.js - User9684

// This JavaScript file is injected into all pages to modify geolocation
// functionality, resulting in spoofed geolocation.

(() => {
	const EVENT_HOLDER = document.documentElement;
	const EVENT_TO_HANDLER = "gs-to-handler";
	const EVENT_FROM_HANDLER = "gs-from-handler";

	const isFirefox = /Firefox\//.test(navigator.userAgent);

	const eventListeners = new Map();
	const events = new Map();
	const watchers = new Map();
	const nativeFunctionSources = new WeakMap();

	let activeFirefoxCallbackTrace = null;
	let watcherIdCounter = 0;
	let requestIdCounter = 0;
	let validationIdCounter = 0;
	let permissionRequestIdCounter = 0;

	if (isFirefox) {
		const stackDescriptor = Object.getOwnPropertyDescriptor(
			Error.prototype,
			"stack",
		);

		if (stackDescriptor?.configurable && stackDescriptor.get) {
			Object.defineProperty(Error.prototype, "stack", {
				...stackDescriptor,
				get() {
					const stack = Reflect.apply(stackDescriptor.get, this, []);

					if (
						typeof stack !== "string"
						|| !activeFirefoxCallbackTrace
					) {
						return stack;
					}

					const lines = stack.split("\n");
					const callbackFrameIndex = lines.findIndex(line =>
						line.includes("VoidFunction")
						|| line.includes("queueGeolocationCallback"),
					);

					if (callbackFrameIndex < 0) {
						return stack;
					}

					const callerFrames = activeFirefoxCallbackTrace.trace
						.split("\n")
						.filter(Boolean)
						.slice(2);

					if (callerFrames.length === 0) {
						return stack;
					}

					callerFrames[0]
						= `${activeFirefoxCallbackTrace.frameName}*${callerFrames[0]}`;

					return [
						...lines
							.slice(0, callbackFrameIndex)
							.filter(line =>
								!line.includes("queueGeolocationCallback"),
							),
						...callerFrames,
					].join("\n");
				},
			});
		}
	}

	function ParseEventDetail(event) {
		if (typeof event.detail !== "string") {
			return null;
		}

		try {
			return JSON.parse(event.detail);
		}
		catch (_unused) {
			return null;
		}
	}

	function CreateEvent(eventId, eventType, detail) {
		return new CustomEvent(eventId, {
			detail: JSON.stringify({ ...detail, eventType }),
		});
	}

	function SendEvent(eventId, eventType, detail) {
		EVENT_HOLDER.dispatchEvent(CreateEvent(eventId, eventType, detail));
	}

	function DispatchRegisteredEvent(event) {
		const detail = ParseEventDetail(event);
		const listeners = detail && eventListeners.get(detail.eventType);

		if (!listeners) {
			return;
		}

		for (const listener of [...listeners]) {
			listener(event, detail);
		}
	}

	EVENT_HOLDER.addEventListener(EVENT_FROM_HANDLER, DispatchRegisteredEvent);

	function ListenForEvent(eventType, listener) {
		let listeners = eventListeners.get(eventType);

		if (!listeners) {
			listeners = new Set();
			eventListeners.set(eventType, listeners);
		}

		listeners.add(listener);
		return () => {
			listeners.delete(listener);

			if (listeners.size === 0) {
				eventListeners.delete(eventType);
			}
		};
	}

	const originalFunctionToString = Function.prototype.toString;
	const nativeFunctionToStringSource = originalFunctionToString.call(
		originalFunctionToString,
	);

	const nativeFunctionToString = new Proxy(originalFunctionToString, {
		apply(target, thisArg, args) {
			const registeredSource = nativeFunctionSources.get(thisArg);

			if (registeredSource) {
				return registeredSource;
			}

			return Reflect.apply(target, thisArg, args);
		},
	});
	nativeFunctionSources.set(
		nativeFunctionToString,
		nativeFunctionToStringSource,
	);
	Function.prototype.toString = nativeFunctionToString;

	function CreateNativeLikeObject(prototype, properties) {
		const target = Object.create(prototype);
		const propertyNames = Object.keys(properties);

		Object.defineProperties(
			target,
			Object.fromEntries(
				propertyNames.map(name => [
					name,
					{
						value: properties[name],
						enumerable: false,
						writable: false,
						configurable: true,
					},
				]),
			),
		);

		return new Proxy(target, {
			ownKeys() {
				return [];
			},
			getOwnPropertyDescriptor(object, name) {
				if (propertyNames.includes(name)) {
					return undefined;
				}

				return Reflect.getOwnPropertyDescriptor(object, name);
			},
		});
	}

	async function generateFakeCoords(config) {
		return CreateNativeLikeObject(GeolocationCoordinates.prototype, {
			latitude: config.latitude,
			longitude: config.longitude,
			accuracy: config.accuracy,
			altitude: null,
			altitudeAccuracy: null,
			heading: null,
			speed: null,
		});
	}

	async function generateFakePosition(config) {
		const coords = await generateFakeCoords(config);

		return CreateNativeLikeObject(GeolocationPosition.prototype, {
			coords,
			timestamp: Date.now(),
		});
	}

	function createPermissionStatus(state) {
		const target = Object.create(PermissionStatus.prototype);

		Object.defineProperties(target, {
			onchange: {
				value: null,
				enumerable: true,
				writable: true,
				configurable: true,
			},
		});

		return new Proxy(target, {
			get(object, name, receiver) {
				if (name === "state") {
					return state;
				}

				return Reflect.get(object, name, receiver);
			},
		});
	}

	function getSpoofedPermissionState() {
		const permissionRequestId = ++permissionRequestIdCounter;

		return new Promise((resolve) => {
			let removeListener;
			removeListener = ListenForEvent(
				"permission-response",
				(_event, detail) => {
					if (detail.permissionRequestId !== permissionRequestId) {
						return;
					}

					removeListener();
					resolve(createPermissionStatus(detail.state));
				},
			);
			SendEvent(EVENT_TO_HANDLER, "permission-request", {
				permissionRequestId,
			});
		});
	}

	function executeWithNativeArity(receiver, originalFunction, args) {
		switch (args.length) {
			case 0:
				return originalFunction.call(receiver);
			case 1:
				return originalFunction.call(receiver, args[0]);
			case 2:
				return originalFunction.call(
					receiver,
					args[0],
					args[1],
				);
			default:
				return originalFunction.call(
					receiver,
					args[0],
					args[1],
					args[2],
				);
		}
	}

	function validateNativeArguments(method, originalFunction, args) {
		const validationId = ++validationIdCounter;
		const callerStack = new Error().stack;
		let validationError;
		const validationArgs = args.map(argument =>
			typeof argument === "function"
				? { __geospoofFunction: true }
				: argument,
		);

		let removeListener;
		removeListener = ListenForEvent(
			"validation-response",
			(_event, detail) => {
				if (detail.validationId !== validationId) {
					return;
				}

				removeListener();
				validationError = detail.error;
			},
		);
		SendEvent(EVENT_TO_HANDLER, "validation-request", {
			validationId,
			method,
			args: validationArgs,
		});

		if (validationError) {
			let error;

			try {
				executeWithNativeArity(navigator.geolocation, originalFunction, args);
			}
			catch (nativeError) {
				error = nativeError;
			}

			if (!error) {
				error = new Error(validationError.message);
				error.name = validationError.name;
			}

			error.message = error.message.replace(
				/^Failed to execute '[^']+' on '[^']+': /,
				"",
			);

			if (callerStack) {
				const callSite = callerStack
					.split("\n")
					.slice(1)
					.filter(line => !line.includes("client.js"))
					.join("\n");
				error.stack = `${error.name}: ${error.message}\n${callSite}`;
			}

			throw error;
		}
	}

	function generateSpoofedFunction(originalFunction, newFunction) {
		const spoofedFunction = new Proxy(originalFunction, {
			apply(target, thisArg, args) {
				return newFunction.apply(thisArg, args);
			},
		});

		nativeFunctionSources.set(
			spoofedFunction,
			originalFunctionToString.call(originalFunction),
		);

		return spoofedFunction;
	}

	function queueGeolocationCallback(
		callback,
		argument,
		trace,
		frameName,
	) {
		if (!callback) {
			return;
		}

		if (!isFirefox) {
			queueMicrotask(callback.bind(undefined, argument));
			return;
		}

		queueMicrotask(() => {
			const previousTrace = activeFirefoxCallbackTrace;
			activeFirefoxCallbackTrace = { trace, frameName };

			try {
				Reflect.apply(callback, undefined, [argument]);
			}
			finally {
				activeFirefoxCallbackTrace = previousTrace;
			}
		});
	}

	const originalGetCurrentPosition
		= window.navigator.geolocation.getCurrentPosition;
	const originalWatchPosition = window.navigator.geolocation.watchPosition;
	const originalClearWatch = window.navigator.geolocation.clearWatch;
	const originalPermissionsQuery = window.navigator.permissions.query;

	const geolocationPrototype = Object.getPrototypeOf(
		window.navigator.geolocation,
	);
	const permissionsPrototype = Object.getPrototypeOf(
		window.navigator.permissions,
	);

	function installGeolocationMethod(name, method) {
		const descriptor = Object.getOwnPropertyDescriptor(
			geolocationPrototype,
			name,
		);

		if (!descriptor?.configurable) {
			return false;
		}

		Object.defineProperty(geolocationPrototype, name, {
			...descriptor,
			value: method,
		});
		return true;
	}

	const spoofedGetCurrentPosition = generateSpoofedFunction(
		originalGetCurrentPosition,
		function (...args) {
			validateNativeArguments(
				"getCurrentPosition",
				originalGetCurrentPosition,
				args,
			);

			const trueTrace = new Error().stack.toString();

			const [success, fail, options] = args;

			const requestId = ++requestIdCounter;
			const callbacks = { success, fail, timer: null, trueTrace };

			if (Number.isFinite(options?.timeout)) {
				callbacks.timer = setTimeout(() => {
					if (events.delete(requestId) && fail) {
						const timeoutExpiredResp = CreateNativeLikeObject(
							GeolocationPositionError.prototype,
							{
								code: 3,
								message: "Timeout expired",
							},
						);

						queueGeolocationCallback(
							fail,
							timeoutExpiredResp,
							trueTrace,
							"PositionErrorCallback",
						);
					}
				}, options.timeout);
			}

			events.set(requestId, callbacks);

			SendEvent(EVENT_TO_HANDLER, "request-cpos", { requestId, options });
		},
	);

	const spoofedWatchPosition = generateSpoofedFunction(
		originalWatchPosition,
		function (...args) {
			validateNativeArguments("watchPosition", originalWatchPosition, args);

			const [success, fail, options] = args;

			const trueTrace = new Error().stack.toString();
			const watcherId = ++watcherIdCounter;

			watchers.set(watcherId, { success, fail, trueTrace });

			SendEvent(EVENT_TO_HANDLER, "request-watchpos", {
				watcherId,
				options,
			});

			return watcherId;
		},
	);

	const spoofedClearWatch = generateSpoofedFunction(
		originalClearWatch,
		function (watcherId) {
			if (watchers.has(watcherId)) {
				watchers.delete(watcherId);
			}
		},
	);

	installGeolocationMethod(
		"getCurrentPosition",
		spoofedGetCurrentPosition,
	) || (window.navigator.geolocation.getCurrentPosition
		= spoofedGetCurrentPosition);
	installGeolocationMethod("watchPosition", spoofedWatchPosition)
	|| (window.navigator.geolocation.watchPosition = spoofedWatchPosition);
	installGeolocationMethod("clearWatch", spoofedClearWatch)
	|| (window.navigator.geolocation.clearWatch = spoofedClearWatch);

	const spoofedPermissionsQuery = generateSpoofedFunction(
		originalPermissionsQuery,
		function (...args) {
			executeWithNativeArity(
				navigator.permissions,
				originalPermissionsQuery,
				args,
			);

			if (args[0]?.name !== "geolocation") {
				return executeWithNativeArity(
					navigator.permissions,
					originalPermissionsQuery,
					args,
				);
			}

			return getSpoofedPermissionState();
		},
	);

	const permissionsQueryDescriptor = Object.getOwnPropertyDescriptor(
		permissionsPrototype,
		"query",
	);

	if (permissionsQueryDescriptor?.configurable) {
		Object.defineProperty(permissionsPrototype, "query", {
			...permissionsQueryDescriptor,
			value: spoofedPermissionsQuery,
		});
	}

	ListenForEvent("response-cpos", async (_event, eventDetail) => {
		const { requestId, detail, error } = eventDetail;
		const callbacks = events.get(requestId);

		if (callbacks) {
			events.delete(requestId);

			if (callbacks.timer) {
				clearTimeout(callbacks.timer);
			}

			if (error) {
				const callback = callbacks.fail;

				if (callback) {
					queueGeolocationCallback(
						callback,
						error,
						callbacks.trueTrace,
						"PositionErrorCallback",
					);
				}
			}
			else {
				const position = await generateFakePosition(detail);
				const callback = callbacks.success;

				queueGeolocationCallback(
					callback,
					position,
					callbacks.trueTrace,
					"PositionCallback",
				);
			}
		}
	});

	ListenForEvent(
		"response-watchpos",
		async (_event, eventDetail) => {
			const { watcherId, detail, error } = eventDetail;

			if (watchers.has(watcherId)) {
				const callbacks = watchers.get(watcherId);

				if (error) {
					const callback = callbacks.fail;

					if (callback) {
						queueGeolocationCallback(
							callback,
							error,
							callbacks.trueTrace,
							"PositionErrorCallback",
						);
					}
				}
				else {
					const position = await generateFakePosition(detail);
					const callback = callbacks.success;

					queueGeolocationCallback(
						callback,
						position,
						callbacks.trueTrace,
						"PositionCallback",
					);
				}
			}
		},
	);

	if (document.location?.pathname?.startsWith("/maps")) {
		ListenForEvent(
			"map-request",
			async (_event, eventDetail) => {
				const path = document.location.pathname;
				const split = path.split("@")[1]?.split(",");

				const lat = parseFloat(split?.[0]);
				const lng = parseFloat(split?.[1]);

				if (Number.isFinite(lat) && Number.isFinite(lng)) {
					SendEvent(EVENT_TO_HANDLER, "map-response", {
						requestId: eventDetail.requestId,
						lat,
						lng,
					});
				}
				else {
					SendEvent(EVENT_TO_HANDLER, "map-response", {
						requestId: eventDetail.requestId,
						error: "Invalid coordinates",
					});
				}
			},
		);
	}
})();
