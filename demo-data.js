// Dữ liệu mẫu (cùng cấu trúc với API thật) để xem thử giao diện khi chưa nối API. Không phải dữ liệu thật.
(function () {
  function d(offsetDays) {
    var t = new Date();
    t.setDate(t.getDate() + offsetDays);
    return ('0' + t.getDate()).slice(-2) + '/' + ('0' + (t.getMonth() + 1)).slice(-2) + '/' + t.getFullYear();
  }
  var today = d(0);
  window.DEMO_DATA = {
    ok: true, version: 2, updatedAt: new Date().toISOString(), today: today, errors: [],
    giayto: {
      ships: [
        { shipCode: 'TA', shipName: 'Tàu mẫu A', regNo: 'XX 0001', type: 'Tàu khách', status: 'Hoạt động', manager: 'Người phụ trách 1' },
        { shipCode: 'TB', shipName: 'Tàu mẫu B', regNo: 'XX 0002', type: 'Tàu khách', status: 'Hoạt động', manager: 'Người phụ trách 2' },
        { shipCode: 'TC', shipName: 'Tàu mẫu C', regNo: 'XX 0003', type: 'Tàu dịch vụ', status: 'Sửa chữa', manager: '' }
      ],
      docTypes: [
        { code: 'DANG_KY', name: 'Giấy chứng nhận đăng ký', hasExpiry: false, required: true, order: 1 },
        { code: 'DANG_KIEM', name: 'Giấy chứng nhận đăng kiểm', hasExpiry: true, required: true, order: 2 },
        { code: 'VSATTP', name: 'Giấy chứng nhận VSATTP', hasExpiry: true, required: false, order: 3 }
      ],
      documents: [
        { id: '1', shipCode: 'TA', typeCode: 'DANG_KY', docName: 'Giấy chứng nhận đăng ký', docNumber: 'DK-01', issuer: 'Cơ quan A', issueDate: d(-700), expiryDate: '', files: [] },
        { id: '2', shipCode: 'TA', typeCode: 'DANG_KIEM', docName: 'Giấy chứng nhận đăng kiểm', docNumber: 'DKM-11', issuer: 'Cơ quan B', issueDate: d(-330), expiryDate: d(20), files: [] },
        { id: '3', shipCode: 'TB', typeCode: 'DANG_KIEM', docName: 'Giấy chứng nhận đăng kiểm', docNumber: 'DKM-12', issuer: 'Cơ quan B', issueDate: d(-400), expiryDate: d(-5), files: [] },
        { id: '4', shipCode: 'TB', typeCode: 'VSATTP', docName: 'Giấy chứng nhận VSATTP', docNumber: 'VS-77', issuer: 'Cơ quan C', issueDate: d(-300), expiryDate: d(45), files: [] },
        { id: '5', shipCode: 'TC', typeCode: 'DANG_KY', docName: 'Giấy chứng nhận đăng ký', docNumber: 'DK-03', issuer: 'Cơ quan A', issueDate: d(-200), expiryDate: '', files: [] }
      ]
    },
    nhansu: {
      ships: [
        { shipCode: 'TA', shipName: 'Tàu mẫu A' },
        { shipCode: 'TB', shipName: 'Tàu mẫu B' },
        { shipCode: 'TC', shipName: 'Tàu mẫu C' },
        { shipCode: 'TD', shipName: 'Tàu mẫu D' }
      ],
      crew: [
        { crewId: 'TA_1', fullName: 'Thuyền viên 1', phone: '0900000001', doc: '000000000001', dob: '01/01/1980', contractType: 'Không xác định thời hạn', contractNumber: 'HD-01', contractSigned: d(-800), contractStart: d(-800), contractEnd: '', shipCode: 'TA', position: 'Thuyền trưởng', department: 'Boong', employmentStatus: 'working', certificate: 'Thuyền trưởng hạng 3', certExpiry: d(300), certificates: [] },
        { crewId: 'TA_2', fullName: 'Thuyền viên 2', phone: '0900000002', doc: '000000000002', dob: '15/06/1985', contractType: 'Có thời hạn', contractNumber: 'HD-02', contractSigned: d(-300), contractStart: d(-300), contractEnd: d(65), shipCode: 'TA', position: 'Máy trưởng', department: 'Máy', employmentStatus: 'working', certificate: 'Máy trưởng hạng 3', certExpiry: d(30), certificates: [{ type: 'Huấn luyện cơ bản', number: 'HL-2', expiry: d(-3) }] },
        { crewId: 'TB_1', fullName: 'Thuyền viên 3', shipCode: 'TB', position: 'Thuyền trưởng', department: 'Boong', employmentStatus: 'working', certificate: '', certExpiry: d(-10), certificates: [] },
        { crewId: 'TB_2', fullName: 'Thuyền viên 4', shipCode: 'TB', position: 'Thủy thủ', department: 'Boong', employmentStatus: 'working', certificate: '', certExpiry: d(500), certificates: [] },
        { crewId: 'TD_1', fullName: 'Thuyền viên 5', shipCode: 'TD', position: 'Thợ máy', department: 'Máy', employmentStatus: 'working', certificate: '', certExpiry: '', certificates: [] },
        { crewId: 'X_1', fullName: 'Thuyền viên 6', shipCode: '', position: 'Thủy thủ', department: 'Boong', employmentStatus: 'resigned', certificate: '', certExpiry: d(150), certificates: [] }
      ],
      todayTrip: {
        date: today, locked: false, selected: ['TA', 'TB'],
        boats: {
          TA: { route: 'Tuyến mẫu 1', guests: 20, crew: [{ crewId: 'TA_1', role: 'Thuyền trưởng' }, { crewId: 'TB_2', role: 'Thủy thủ' }] },
          TB: { route: 'Tuyến mẫu 2', guests: 12, crew: [{ crewId: 'TB_1', role: 'Thuyền trưởng' }] }
        }
      },
      onLeave: [{ crewId: 'TA_2', from: d(-1), to: d(2), type: 'P' }],
      planned: [
        { date: d(5), crewId: 'TB_2', shipCode: 'TB', status: 'approved' },
        { date: d(6), crewId: 'TB_2', shipCode: 'TB', status: 'approved' },
        { date: d(9), crewId: 'TA_1', shipCode: 'TA', status: 'pending' },
        { date: d(10), crewId: 'TD_1', shipCode: 'TD', status: 'pending' }
      ],
      attendance: [
        { date: d(-9), crewId: 'TB_1', code: 'P', codeName: 'Ngày nghỉ theo quy định', source: 'don' },
        { date: d(-8), crewId: 'TB_1', code: 'RO', codeName: 'Việc riêng không lương', source: 'sua' },
        { date: d(-1), crewId: 'TA_2', code: 'P', codeName: 'Ngày nghỉ theo quy định', source: 'don' },
        { date: d(0), crewId: 'TA_2', code: 'P', codeName: 'Ngày nghỉ theo quy định', source: 'don' },
        { date: d(-4), crewId: 'TB_2', code: 'PN', codeName: 'Nghỉ phép năm', source: 'chuyen' }
      ]
    }
  };

  // Tài khoản mẫu cho trang quản trị (chỉ ở chế độ xem thử, không lưu đi đâu).
  window.DEMO_USERS = {
    roles: [
      { key: 'admin', label: 'Quản trị hệ thống' }, { key: 'quanly', label: 'Ban quản lý' },
      { key: 'giayto', label: 'Phụ trách giấy tờ' }, { key: 'nhansu', label: 'Phụ trách nhân sự' },
      { key: 'tau', label: 'Thuyền trưởng / Tàu', needShips: true }
    ],
    users: [
      { username: 'admin', name: 'Quản trị viên', role: 'admin', ships: [], active: true, lastLogin: today + ' 08:15' },
      { username: 'quanly', name: 'Ban giám đốc', role: 'quanly', ships: [], active: true, lastLogin: '' },
      { username: 'tau.ta', name: 'Thuyền trưởng tàu A', role: 'tau', ships: ['TA'], active: true, lastLogin: '' }
    ]
  };
})();
