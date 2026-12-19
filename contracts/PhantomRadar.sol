// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract PhantomRadar {
    // MIP-8 uyumlu tek 256-bit storage slot (16 + 16 + 32 + 32 = 96 bit)
    struct PingData {
        uint16 x;
        uint16 y;
        uint32 roundId;
        uint32 totalPings;
    }

    struct JammerData {
        uint16 x;
        uint16 y;
        uint32 roundId;
        uint64 timestamp;
    }

    // PARALEL YURUTME ANAHTARI: Her oyuncu kendi slotuna yazar (Zero State Contention)
    mapping(address => PingData) public lastPing;
    mapping(address => JammerData) public lastJammer;

    address public admin;
    address public reliefFund;
    uint32 public currentRoundId;
    bytes32 public currentCommitHash;
    bool public roundActive;
    uint256 public prizePool;

    uint256 public constant JAMMER_FEE = 0.005 ether;
    int256 public constant WIN_RADIUS_SQ = 1600; // 40^2

    event AdminTransferred(address indexed oldAdmin, address indexed newAdmin);
    event RoundStarted(uint32 indexed roundId, bytes32 commitHash, uint256 initialPool);
    event RoundCancelled(uint32 indexed roundId);
    event PoolFunded(uint32 indexed roundId, address indexed sponsor, uint256 amount);
    event PingSent(uint32 indexed roundId, address indexed player, uint16 x, uint16 y);
    event JammerDeployed(uint32 indexed roundId, address indexed player, uint16 x, uint16 y);
    event RoundFinished(
        uint32 indexed roundId,
        address indexed winner,
        address indexed mvp,
        uint16 targetX,
        uint16 targetY,
        uint256 winnerShare,
        uint256 mvpShare,
        uint256 reliefShare
    );

    modifier onlyAdmin() {
        require(msg.sender == admin, "Sadece admin");
        _;
    }

    constructor(address _reliefFund) {
        require(_reliefFund != address(0), "Gecersiz fon adresi");
        admin = msg.sender;
        reliefFund = _reliefFund;
    }

    // Post-Quantum / Key Rotation best practice (Monad roadmap uyumlu)
    function transferAdmin(address _newAdmin) external onlyAdmin {
        require(_newAdmin != address(0), "Gecersiz admin adresi");
        address oldAdmin = admin;
        admin = _newAdmin;
        emit AdminTransferred(oldAdmin, _newAdmin);
    }

    function startRound(bytes32 _commitHash) external payable onlyAdmin {
        require(!roundActive, "Once mevcut tur bitmeli");
        currentRoundId += 1;
        currentCommitHash = _commitHash;
        roundActive = true;
        prizePool += msg.value;
        emit RoundStarted(currentRoundId, _commitHash, prizePool);
    }

    // Demo/Acil durum sifirlama kapisi (havuz sonraki tura devreder)
    function cancelRound() external onlyAdmin {
        require(roundActive, "Aktif tur yok");
        roundActive = false;
        emit RoundCancelled(currentRoundId);
    }

    // B2B / DePIN Surdurulebilirlik Kancasi: Disaridan herhangi bir kurum havuzu fonlayabilir
    function fundPrizePool() external payable {
        require(msg.value > 0, "Sifirdan buyuk olmali");
        prizePool += msg.value;
        emit PoolFunded(currentRoundId, msg.sender, msg.value);
    }

    // %100 Paralel (Zero State Contention)
    function sendPing(uint16 _x, uint16 _y) external {
        require(roundActive, "Aktif tur yok");
        require(_x <= 1000 && _y <= 1000, "Koordinat 0-1000 arasi olmali");

        PingData storage p = lastPing[msg.sender];
        p.x = _x;
        p.y = _y;
        p.roundId = currentRoundId;
        p.totalPings += 1;

        emit PingSent(currentRoundId, msg.sender, _x, _y);
    }

    function deployJammer(uint16 _x, uint16 _y) external payable {
        require(roundActive, "Aktif tur yok");
        require(msg.value >= JAMMER_FEE, "En az 0.005 MON gerekli");
        require(_x <= 1000 && _y <= 1000, "Koordinat 0-1000 arasi olmali");

        lastJammer[msg.sender] = JammerData({
            x: _x,
            y: _y,
            roundId: currentRoundId,
            timestamp: uint64(block.timestamp)
        });
        prizePool += msg.value;

        emit JammerDeployed(currentRoundId, msg.sender, _x, _y);
    }

    function finishRound(
        address _winner,
        address _mvp,
        uint16 _targetX,
        uint16 _targetY,
        bytes32 _salt
    ) external onlyAdmin {
        require(roundActive, "Aktif tur yok");

        // 1. COMMIT-REVEAL DOGRULAMASI
        require(
            keccak256(abi.encodePacked(_targetX, _targetY, _salt)) == currentCommitHash,
            "Commit hash uyusmadi!"
        );

        // 2. ON-CHAIN OKLID MESAFE DOGRULAMASI (dx^2 + dy^2 <= 1600)
        validateWinner(_winner, _targetX, _targetY);

        settleRound(_winner, _mvp, _targetX, _targetY);
    }

    function validateWinner(address _winner, uint16 _targetX, uint16 _targetY) private view {
        PingData memory p = lastPing[_winner];
        require(p.roundId == currentRoundId, "Kazanan bu turda ping atmadi!");
        int256 dx = int256(uint256(p.x)) - int256(uint256(_targetX));
        int256 dy = int256(uint256(p.y)) - int256(uint256(_targetY));
        require(dx * dx + dy * dy <= WIN_RADIUS_SQ, "Hedef yaricapi (40) disinda!");
    }

    function settleRound(address _winner, address _mvp, uint16 _targetX, uint16 _targetY) private {
        roundActive = false;
        uint256 total = prizePool;
        prizePool = 0;

        // 3. ANLIK ARACISIZ DAGITIM (%60 Kazanan / %20 InfoGain MVP / %20 Afet Fonu)
        uint256 reliefShare = (total * 20) / 100;
        uint256 mvpShare = 0;
        address actualMvp = _mvp;

        bool validSeparateMvp = (
            _mvp != address(0) &&
            _mvp != _winner &&
            lastPing[_mvp].roundId == currentRoundId
        );
        if (validSeparateMvp) {
            mvpShare = (total * 20) / 100;
        } else {
            actualMvp = _winner;
        }
        uint256 winnerShare = total - reliefShare - mvpShare;

        (bool ok1, ) = payable(_winner).call{value: winnerShare}("");
        require(ok1, "Kazanan odemesi basarisiz");

        if (mvpShare > 0) {
            (bool okMvp, ) = payable(actualMvp).call{value: mvpShare}("");
            require(okMvp, "MVP odemesi basarisiz");
        }

        (bool ok2, ) = payable(reliefFund).call{value: reliefShare}("");
        require(ok2, "Afet fonu odemesi basarisiz");

        emit RoundFinished(
            currentRoundId,
            _winner,
            actualMvp,
            _targetX,
            _targetY,
            winnerShare,
            mvpShare,
            reliefShare
        );
    }
}
