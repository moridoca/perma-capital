// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface ISubFundForReports {
    function gp() external view returns (address);
    function investedValue() external view returns (uint256);
}

/// @title ReportRegistry - off-chain financials, anchored on-chain
/// @notice Most of what investors want to know about the companies a fund owns is not on-chain:
///         revenue, EBITDA, debt, KPIs, the valuation method. The GP publishes that as a report
///         file (JSON, PDF, anything) somewhere public - the repo, IPFS, a website - and records
///         here, per sub-fund, where it is and the keccak256 hash of its exact bytes.
///
///         What this gives readers:
///           - the report cannot be changed afterwards without it showing: the dashboard hashes
///             the file it downloads and compares it with the hash recorded here
///           - who published it and when is on-chain; only the sub-fund's GP can publish
///           - the portfolio value the report states is recorded next to the on-chain
///             investedValue of that moment, so a report that disagrees with the GP's own
///             valuation is visible
///         What it does not give: the figures in the report are still the GP's. Nothing here
///         checks them; an auditor's opinion can be one of the files.
///
///         A correction is a new report for the same period; the old one stays listed.
contract ReportRegistry {
    struct Report {
        string period;          // e.g. "2026-Q4"
        string uri;             // where the file is: a URL, a path relative to the dashboard, or ipfs://
        bytes32 contentHash;    // keccak256 of the file's bytes
        uint256 reportedValue;  // portfolio value the report states, 6 decimals (mUSDC)
        uint256 investedValue;  // the fund's on-chain investedValue when it was published
        uint64 publishedAt;
        address publisher;
    }

    mapping(address => Report[]) private _reports;

    event ReportPublished(
        address indexed fund,
        uint256 indexed index,
        string period,
        string uri,
        bytes32 contentHash,
        uint256 reportedValue,
        uint256 investedValue
    );

    /// @notice The GP of `fund` records a report.
    function publish(address fund, string calldata period, string calldata uri, bytes32 contentHash, uint256 reportedValue)
        external
        returns (uint256 index)
    {
        require(msg.sender == ISubFundForReports(fund).gp(), "Reports: only the fund's GP");
        require(bytes(period).length > 0 && bytes(period).length <= 32, "Reports: period 1 to 32 characters");
        require(bytes(uri).length > 0 && bytes(uri).length <= 256, "Reports: uri 1 to 256 characters");
        require(contentHash != bytes32(0), "Reports: no hash");
        uint256 inv = ISubFundForReports(fund).investedValue();
        index = _reports[fund].length;
        _reports[fund].push(Report(period, uri, contentHash, reportedValue, inv, uint64(block.timestamp), msg.sender));
        emit ReportPublished(fund, index, period, uri, contentHash, reportedValue, inv);
    }

    function count(address fund) external view returns (uint256) {
        return _reports[fund].length;
    }

    function report(address fund, uint256 index) external view returns (Report memory) {
        return _reports[fund][index];
    }
}
