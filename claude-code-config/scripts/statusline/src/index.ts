#!/usr/bin/env bun

import type { StatuslineConfig } from "../statusline.config";
import { defaultConfig } from "../statusline.config";
import { getCcusageData } from "./lib/ccusage";
import { getContextData } from "./lib/context";
import {
	colors,
	formatBranch,
	formatCcusageTime,
	formatCost,
	formatDuration,
	formatPath,
	formatProgressBar,
	formatResetTime,
	formatSession,
} from "./lib/formatters";
import { getGitStatus } from "./lib/git";
import { saveSession } from "./lib/spend";
import type { HookInput } from "./lib/types";
import { getUsageLimits } from "./lib/usage-limits";

function buildFirstLine(
	branch: string,
	dirPath: string,
	modelName: string,
	showSonnetModel: boolean,
	separator: string,
): string {
	const isSonnet = modelName.toLowerCase().includes("sonnet");
	const sep = `${colors.GRAY}${separator}${colors.LIGHT_GRAY}`;

	if (isSonnet && !showSonnetModel) {
		return `${colors.LIGHT_GRAY}${branch} ${sep} ${dirPath}${colors.RESET}`;
	}

	return `${colors.LIGHT_GRAY}${branch} ${sep} ${dirPath} ${sep} ${modelName}${colors.RESET}`;
}

function buildSecondLine(
	sessionCost: string,
	_sessionDuration: string,
	tokensUsed: number,
	tokensMax: number,
	contextPercentage: number,
	fiveHourUtilization: number | null,
	fiveHourReset: string | null,
	ccusageBlockCost: number | null,
	ccusageRemainingMinutes: number | null,
	sessionConfig: StatuslineConfig["session"],
	limitsConfig: StatuslineConfig["limits"],
	separator: string,
): string {
	let line = formatSession(
		sessionCost,
		tokensUsed,
		tokensMax,
		contextPercentage,
		sessionConfig,
	);

	if (fiveHourUtilization !== null && fiveHourReset) {
		const resetTime = formatResetTime(fiveHourReset);
		const sep = `${colors.GRAY}${separator}`;

		if (limitsConfig.showProgressBar) {
			const bar = formatProgressBar(
				fiveHourUtilization,
				limitsConfig.progressBarLength,
				limitsConfig.color,
			);
			line += ` ${sep} L: ${bar} ${colors.LIGHT_GRAY}${fiveHourUtilization}${colors.GRAY}% ${colors.GRAY}(${resetTime} left)`;
		} else {
			line += ` ${sep} L:${colors.LIGHT_GRAY} ${fiveHourUtilization}${colors.GRAY}% ${colors.GRAY}(${resetTime} left)`;
		}
	}

	if (ccusageBlockCost !== null) {
		const sep = `${colors.GRAY}${separator}`;
		line += ` ${sep} ${colors.GRAY}B:${colors.LIGHT_GRAY} $${ccusageBlockCost.toFixed(2)}`;

		if (ccusageRemainingMinutes !== null && ccusageRemainingMinutes > 0) {
			const timeLeft = formatCcusageTime(ccusageRemainingMinutes);
			line += ` ${colors.GRAY}(${timeLeft} left)`;
		}
	}

	line += colors.RESET;

	return line;
}

// Use top-level await (required for Bun stdin on Windows/MINGW)
try {
	const inputText = await Bun.stdin.text();
	const input: HookInput = JSON.parse(inputText);

	await saveSession(input);

	const git = await getGitStatus();
	const branch = formatBranch(git, defaultConfig.git);
	const dirPath = formatPath(
		input.workspace.current_dir,
		defaultConfig.pathDisplayMode,
	);

	const contextData = await getContextData({
		transcriptPath: input.transcript_path,
		maxContextTokens: defaultConfig.context.maxContextTokens,
		autocompactBufferTokens: defaultConfig.context.autocompactBufferTokens,
		useUsableContextOnly: defaultConfig.context.useUsableContextOnly,
		overheadTokens: defaultConfig.context.overheadTokens,
	});
	const usageLimits = await getUsageLimits();
	const ccusageData = await getCcusageData();

	const sessionCost = formatCost(input.cost.total_cost_usd);
	const sessionDuration = formatDuration(input.cost.total_duration_ms);

	const firstLine = buildFirstLine(
		branch,
		dirPath,
		input.model.display_name,
		defaultConfig.showSonnetModel,
		defaultConfig.separator,
	);
	const secondLine = buildSecondLine(
		sessionCost,
		sessionDuration,
		contextData.tokens,
		defaultConfig.context.maxContextTokens,
		contextData.percentage,
		usageLimits.five_hour?.utilization ?? null,
		usageLimits.five_hour?.resets_at ?? null,
		ccusageData.blockCost,
		ccusageData.remainingMinutes,
		defaultConfig.session,
		defaultConfig.limits,
		defaultConfig.separator,
	);

	if (defaultConfig.oneLine) {
		const sep = ` ${colors.GRAY}${defaultConfig.separator}${colors.LIGHT_GRAY} `;
		console.log(`${firstLine}${sep}${secondLine}`);
		console.log(""); // Empty second line for spacing
	} else {
		console.log(firstLine);
		console.log(secondLine);
	}
} catch (error) {
	const errorMessage = error instanceof Error ? error.message : String(error);
	console.log(
		`${colors.RED}Error:${colors.LIGHT_GRAY} ${errorMessage}${colors.RESET}`,
	);
	console.log(`${colors.GRAY}Check statusline configuration${colors.RESET}`);
}
